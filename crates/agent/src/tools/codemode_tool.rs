use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::time::{Duration, Instant};

use async_trait::async_trait;
use rquickjs::function::Async;
use rquickjs::prelude::Promise;
use rquickjs::{AsyncContext, AsyncRuntime, Function};
use serde::Deserialize;
use serde_json::{Value, json};

use crate::error::AgentError;
use crate::tool::{
    AgentTool, ToolCall, ToolContext, ToolOutcome, ToolPermission, ToolRegistry, ToolSpec,
};

const DEFAULT_TIMEOUT_MS: u64 = 60_000;
const MAX_TIMEOUT_MS: u64 = 120_000;
const MAX_MEMORY_BYTES: usize = 64 * 1024 * 1024;
const MAX_STACK_BYTES: usize = 1024 * 1024;
const MAX_TOOL_CALLS_PER_SCRIPT: usize = 40;
const MAX_OUTPUT_CHARS: usize = 16_000;

const BLOCKED_IN_SANDBOX: &[&str] = &["codemode", "show_card", "approval_submit"];

/// `QuickJS` 安全沙箱脚本执行工具（参考 pi codemode：单步并发编排与过滤聚合）
#[derive(Debug)]
pub struct CodemodeTool {
    inner_registry: ToolRegistry,
    callable_names: Vec<String>,
}

impl CodemodeTool {
    pub fn new(inner_registry: ToolRegistry) -> Self {
        let mut callable_names: Vec<String> = inner_registry
            .specs()
            .into_iter()
            .map(|s| s.name)
            .filter(|name| !BLOCKED_IN_SANDBOX.contains(&name.as_str()))
            .collect();
        callable_names.sort_unstable();
        Self {
            inner_registry,
            callable_names,
        }
    }
}

/// 在所有常规工具注册完毕后调用：为当前会话挂载 `codemode`（自动继承当前所有非门禁工具）
pub fn register_codemode_tool(registry: &mut ToolRegistry) {
    let snapshot = registry.clone();
    registry.register(Arc::new(CodemodeTool::new(snapshot)));
}

#[derive(Debug, Deserialize)]
struct CodemodeArgs {
    script: String,
    #[serde(default)]
    timeout_ms: Option<u64>,
}

fn tool_err(msg: impl Into<String>) -> AgentError {
    AgentError::ToolExecution {
        tool: "codemode".to_string(),
        message: msg.into(),
    }
}

fn truncate_chars(text: &str, max_chars: usize) -> (String, bool) {
    let total = text.chars().count();
    if total <= max_chars {
        return (text.to_string(), false);
    }
    let head: String = text.chars().take(max_chars).collect();
    (
        format!("{head}\n... [输出已截断，原长 {total} 字符；请在脚本内先过滤/汇总再 return]"),
        true,
    )
}

async fn dispatch_from_sandbox(
    registry: ToolRegistry,
    ctx: ToolContext,
    call_counter: Arc<AtomicUsize>,
    name: String,
    args_json: String,
) -> String {
    if BLOCKED_IN_SANDBOX.contains(&name.as_str()) {
        return json!({
            "__tool_error": format!("工具 `{name}` 属于人工确认或外部写门禁工具，禁止在 codemode 沙箱中调用；请结束脚本后在主循环直接调用。")
        })
        .to_string();
    }
    let count = call_counter.fetch_add(1, Ordering::SeqCst) + 1;
    if count > MAX_TOOL_CALLS_PER_SCRIPT {
        return json!({
            "__tool_error": format!("单次 codemode 脚本工具调用已达上限（{MAX_TOOL_CALLS_PER_SCRIPT} 次），请缩小范围或分批处理。")
        })
        .to_string();
    }
    let args: Value = match serde_json::from_str(&args_json) {
        Ok(v) => v,
        Err(err) => {
            return json!({ "__tool_error": format!("工具 `{name}` 参数 JSON 无效: {err}") })
                .to_string();
        }
    };
    let call = ToolCall {
        id: format!("cm_{count}"),
        name: name.clone(),
        arguments: args,
    };
    match registry.dispatch(&call, &ctx).await {
        Ok(ToolOutcome::Completed(val)) => val.to_string(),
        Ok(ToolOutcome::SuspendForCard(_)) => {
            json!({ "__tool_error": format!("工具 `{name}` 需要交互卡片，请在主循环调用。") })
                .to_string()
        }
        Err(err) => json!({ "__tool_error": err.to_string() }).to_string(),
    }
}

fn build_wrapper_source(user_script: &str) -> String {
    let serialized = serde_json::to_string(user_script).unwrap_or_else(|_| "\"\"".to_string());
    format!(
        r#"
(async () => {{
  const __outputs = [];
  const __logs = [];
  const __fmt = (v) => (typeof v === "string" ? v : JSON.stringify(v));
  globalThis.text = (v) => {{ __outputs.push(__fmt(v)); }};
  globalThis.console = {{
    log: (...a) => __logs.push(a.map(__fmt).join(" ")),
    info: (...a) => __logs.push(a.map(__fmt).join(" ")),
    warn: (...a) => __logs.push("[warn] " + a.map(__fmt).join(" ")),
    error: (...a) => __logs.push("[error] " + a.map(__fmt).join(" ")),
  }};
  globalThis.tools = new Proxy({{}}, {{
    get: (_t, prop) => async (args = {{}}) => {{
      const raw = await __invoke_tool(String(prop), JSON.stringify(args ?? {{}}));
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && parsed.__tool_error) {{
        throw new Error(String(parsed.__tool_error));
      }}
      return parsed;
    }},
  }});
  const AsyncFn = Object.getPrototypeOf(async function () {{}}).constructor;
  try {{
    const fn = new AsyncFn({serialized});
    const ret = await fn();
    if (ret !== undefined) __outputs.push(__fmt(ret));
    return JSON.stringify({{ ok: true, outputs: __outputs, logs: __logs }});
  }} catch (err) {{
    const msg = err && err.message ? String(err.message) : String(err);
    const stack = err && err.stack ? String(err.stack) : "";
    return JSON.stringify({{
      ok: false,
      error: stack && !stack.includes(msg) ? msg + "\n" + stack : (stack || msg),
      outputs: __outputs,
      logs: __logs,
    }});
  }}
}})()
"#
    )
}

async fn run_sandbox_inner(
    registry: ToolRegistry,
    ctx: ToolContext,
    main_handle: tokio::runtime::Handle,
    wrapper: String,
    call_counter: Arc<AtomicUsize>,
    cancelled: Arc<AtomicBool>,
) -> Result<Value, AgentError> {
    let runtime = AsyncRuntime::new().map_err(|e| tool_err(format!("QuickJS init failed: {e}")))?;
    runtime.set_memory_limit(MAX_MEMORY_BYTES).await;
    runtime.set_max_stack_size(MAX_STACK_BYTES).await;

    let cancel_flag = Arc::clone(&cancelled);
    runtime
        .set_interrupt_handler(Some(Box::new(move || cancel_flag.load(Ordering::Relaxed))))
        .await;

    let context = AsyncContext::full(&runtime)
        .await
        .map_err(|e| tool_err(format!("QuickJS context failed: {e}")))?;

    context
        .async_with(async |js_ctx| {
            let global = js_ctx.globals();
            let cb = Function::new(
                js_ctx.clone(),
                Async(move |name: String, args_json: String| {
                    let reg = registry.clone();
                    let c = ctx.clone();
                    let ctr = Arc::clone(&call_counter);
                    let handle = main_handle.clone();
                    async move {
                        handle
                            .spawn(dispatch_from_sandbox(reg, c, ctr, name, args_json))
                            .await
                            .unwrap_or_else(|e| {
                                json!({ "__tool_error": format!("tool task join error: {e}") })
                                    .to_string()
                            })
                    }
                }),
            )
            .map_err(|e| tool_err(format!("bind __invoke_tool failed: {e}")))?;
            global
                .set("__invoke_tool", cb)
                .map_err(|e| tool_err(format!("set __invoke_tool failed: {e}")))?;

            let promise: Promise = js_ctx
                .eval(wrapper.as_bytes())
                .map_err(|e| tool_err(format!("JS eval error: {e}")))?;
            let raw: String = promise
                .into_future()
                .await
                .map_err(|e| tool_err(format!("JS execution error: {e}")))?;
            serde_json::from_str::<Value>(&raw)
                .map_err(|e| tool_err(format!("invalid sandbox result json: {e}")))
        })
        .await
        .map_err(|e| tool_err(format!("QuickJS job error: {e}")))?
}

async fn run_sandbox_script(
    registry: ToolRegistry,
    ctx: ToolContext,
    script: &str,
    timeout_ms: u64,
) -> Result<(Value, usize, u64), AgentError> {
    let start = Instant::now();
    let main_handle = tokio::runtime::Handle::current();
    let wrapper = build_wrapper_source(script);
    let call_counter = Arc::new(AtomicUsize::new(0));
    let cancelled = Arc::new(AtomicBool::new(false));

    let ctr_worker = Arc::clone(&call_counter);
    let cancel_worker = Arc::clone(&cancelled);
    let worker = tokio::task::spawn_blocking(move || {
        let local_rt = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .map_err(|e| tool_err(format!("sandbox tokio runtime failed: {e}")))?;
        local_rt.block_on(run_sandbox_inner(
            registry,
            ctx,
            main_handle,
            wrapper,
            ctr_worker,
            cancel_worker,
        ))
    });

    let outcome =
        if let Ok(joined) = tokio::time::timeout(Duration::from_millis(timeout_ms), worker).await {
            joined.map_err(|e| tool_err(format!("sandbox worker panicked: {e}")))??
        } else {
            cancelled.store(true, Ordering::Relaxed);
            return Err(tool_err(format!(
                "codemode 脚本执行超时（超过 {timeout_ms}ms）"
            )));
        };

    let dur_ms = u64::try_from(start.elapsed().as_millis()).unwrap_or(u64::MAX);
    Ok((outcome, call_counter.load(Ordering::SeqCst), dur_ms))
}

#[async_trait]
impl AgentTool for CodemodeTool {
    fn spec(&self) -> ToolSpec {
        let tool_list = self.callable_names.join(", ");
        ToolSpec {
            name: "codemode".to_string(),
            description: format!(
                "在安全 QuickJS 沙箱中执行一段异步 JavaScript 脚本，用于批量并发编排多工具调用并过滤/聚合大结果（仅返回精简输出，大幅提速并省上下文）。\
                 适用场景：同步并解析 ≥3 封邮件/附件、批量抓短链、批量查重与入账、复杂数据筛选汇总。单票或简单问答请直接调原子工具。\
                 支持顶层 await、Promise.all、tools.<name>(args)、text(val)、console.log(...)、return value。\
                 沙箱内可调用工具：[{tool_list}]。严禁且无法在沙箱内调用 show_card / approval_submit（需在脚本返回摘要后于主循环调用）。"
            ),
            parameters_schema: json!({
                "type": "object",
                "required": ["script"],
                "properties": {
                    "script": {
                        "type": "string",
                        "description": "纯 JavaScript 异步脚本正文（不要包 markdown 代码块），支持顶层 await 与 return。"
                    },
                    "timeout_ms": {
                        "type": "integer",
                        "description": "可选超时毫秒数（默认 60000，最大 120000）"
                    }
                }
            }),
            permission: ToolPermission::LocalWrite,
        }
    }

    async fn execute(
        &self,
        _tool_call_id: &str,
        args: Value,
        ctx: &ToolContext,
    ) -> Result<ToolOutcome, AgentError> {
        let input: CodemodeArgs =
            serde_json::from_value(args).map_err(|e| tool_err(format!("invalid args: {e}")))?;
        let script = input.script.trim();
        if script.is_empty() {
            return Err(tool_err("script 不能为空"));
        }
        let timeout_ms = input
            .timeout_ms
            .unwrap_or(DEFAULT_TIMEOUT_MS)
            .clamp(1_000, MAX_TIMEOUT_MS);

        let (result, tool_calls, wall_ms) =
            run_sandbox_script(self.inner_registry.clone(), ctx.clone(), script, timeout_ms)
                .await?;

        let ok = result["ok"].as_bool().unwrap_or(false);
        let outputs: Vec<&str> = result["outputs"]
            .as_array()
            .map(|a| a.iter().filter_map(Value::as_str).collect())
            .unwrap_or_default();
        let logs: Vec<&str> = result["logs"]
            .as_array()
            .map(|a| a.iter().filter_map(Value::as_str).collect())
            .unwrap_or_default();

        let (joined_out, truncated) = truncate_chars(&outputs.join("\n"), MAX_OUTPUT_CHARS);
        let (joined_logs, _) = truncate_chars(&logs.join("\n"), 4_000);

        Ok(ToolOutcome::Completed(json!({
            "ok": ok,
            "wall_ms": wall_ms,
            "tool_calls": tool_calls,
            "truncated": truncated,
            "output": joined_out,
            "console": joined_logs,
            "error": result.get("error").cloned().unwrap_or(Value::Null),
        })))
    }
}
