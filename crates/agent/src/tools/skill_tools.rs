use std::path::PathBuf;
use std::time::Duration;

use async_trait::async_trait;
use serde_json::{Value, json};
use tokio::process::Command;

use crate::error::AgentError;
use crate::skills::{
    discover_skill_catalog, load_skill_detail, load_skill_reference, resolve_skill_script,
};
use crate::tool::{AgentTool, ToolContext, ToolOutcome, ToolPermission, ToolSpec};

const SCRIPT_TIMEOUT_SECS: u64 = 15;
const MAX_SCRIPT_ARGS: usize = 16;
const MAX_SCRIPT_OUTPUT_BYTES: usize = 32 * 1024;

/// 渐进式披露（Layer 2 / Layer 3）只读工具：
/// - 仅传 `name`：加载 `skills/<name>/SKILL.md` 正文以及 `references/`、`scripts/` 清单；
/// - 传入 `name` + `reference`：按需加载 `skills/<name>/references/<file>` 深层细则。
#[derive(Debug)]
pub struct LoadSkillTool {
    skills_root: PathBuf,
}

impl LoadSkillTool {
    pub fn new(skills_root: PathBuf) -> Self {
        Self { skills_root }
    }
}

#[async_trait]
impl AgentTool for LoadSkillTool {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: "load_skill".to_string(),
            description: "按需加载指定领域技能的完整操作剧本（SKILL.md）、参考文档清单与脚本路径；传入 reference 时按需读取该技能 references/ 下的深层规范文档。"
                .to_string(),
            parameters_schema: json!({
                "type": "object",
                "required": ["name"],
                "properties": {
                    "name": {
                        "type": "string",
                        "description": "技能目录名称，例如 reconcile-and-pack / railway-12306 / ride-hailing-pairing / foreign-receipts / reimbursement-sheets / batch-kickoff"
                    },
                    "reference": {
                        "type": "string",
                        "description": "可选：references/ 下的文档文件名（如 audit-checklist.md），用于按需读取深层财务规则"
                    }
                }
            }),
            permission: ToolPermission::ReadOnly,
        }
    }

    async fn execute(
        &self,
        _tool_call_id: &str,
        args: Value,
        _ctx: &ToolContext,
    ) -> Result<ToolOutcome, AgentError> {
        let name = args
            .get("name")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| AgentError::ToolExecution {
                tool: "load_skill".to_string(),
                message: "missing skill name".to_string(),
            })?;

        if let Some(reference) = args
            .get("reference")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            if let Some(content) = load_skill_reference(&self.skills_root, name, reference) {
                return Ok(ToolOutcome::Completed(json!({
                    "name": name,
                    "reference": reference,
                    "content": content,
                })));
            }
            let available_references = load_skill_detail(&self.skills_root, name)
                .map(|d| d.references)
                .unwrap_or_default();
            return Ok(ToolOutcome::Completed(json!({
                "error": format!("reference '{reference}' not found in skill '{name}'"),
                "available_references": available_references,
            })));
        }

        if let Some(detail) = load_skill_detail(&self.skills_root, name) {
            return Ok(ToolOutcome::Completed(json!({
                "name": name,
                "content": detail.content,
                "references": detail.references,
                "scripts": detail.scripts,
            })));
        }

        let available: Vec<String> = discover_skill_catalog(&self.skills_root)
            .into_iter()
            .map(|s| s.name)
            .collect();
        Ok(ToolOutcome::Completed(json!({
            "error": format!("skill '{name}' not found"),
            "available_skills": available,
        })))
    }
}

/// 受控技能脚本执行工具：仅允许运行 `skills/<skill>/scripts/` 白名单内的 `.py`/`.sh` 只读辅助脚本
#[derive(Debug)]
pub struct RunSkillScriptTool {
    skills_root: PathBuf,
}

impl RunSkillScriptTool {
    pub fn new(skills_root: PathBuf) -> Self {
        Self { skills_root }
    }
}

fn truncate_utf8_bytes(raw: &[u8], limit: usize) -> (String, bool) {
    if raw.len() <= limit {
        return (String::from_utf8_lossy(raw).into_owned(), false);
    }
    let slice = &raw[..limit];
    (String::from_utf8_lossy(slice).into_owned(), true)
}

fn interpreter_for_script(path: &std::path::Path) -> Option<&'static str> {
    match path.extension().and_then(|e| e.to_str()) {
        Some("py") => Some("python3"),
        Some("sh") => Some("bash"),
        _ => None,
    }
}

fn parse_script_args(args: &Value) -> Result<Vec<String>, AgentError> {
    let Some(arr) = args.get("args").and_then(Value::as_array) else {
        return Ok(Vec::new());
    };
    if arr.len() > MAX_SCRIPT_ARGS {
        return Err(AgentError::ToolExecution {
            tool: "run_skill_script".to_string(),
            message: format!("too many script args (max {MAX_SCRIPT_ARGS})"),
        });
    }
    let mut out = Vec::with_capacity(arr.len());
    for item in arr {
        let Some(s) = item.as_str() else {
            return Err(AgentError::ToolExecution {
                tool: "run_skill_script".to_string(),
                message: "all script args must be strings".to_string(),
            });
        };
        if s.contains('\0') {
            return Err(AgentError::ToolExecution {
                tool: "run_skill_script".to_string(),
                message: "null byte not allowed in script args".to_string(),
            });
        }
        out.push(s.to_string());
    }
    Ok(out)
}

#[async_trait]
impl AgentTool for RunSkillScriptTool {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: "run_skill_script".to_string(),
            description: "执行指定技能目录下白名单内的确定性辅助脚本（如 batch_context.py、preflight_audit.py），返回结构化 JSON 或文本结果。"
                .to_string(),
            parameters_schema: json!({
                "type": "object",
                "required": ["skill", "script"],
                "properties": {
                    "skill": {
                        "type": "string",
                        "description": "技能目录名称，例如 batch-kickoff / reimbursement-sheets"
                    },
                    "script": {
                        "type": "string",
                        "description": "脚本文件名，例如 batch_context.py / preflight_audit.py"
                    },
                    "args": {
                        "type": "array",
                        "items": { "type": "string" },
                        "description": "可选：传给脚本的命令行参数列表"
                    }
                }
            }),
            permission: ToolPermission::ReadOnly,
        }
    }

    async fn execute(
        &self,
        _tool_call_id: &str,
        args: Value,
        ctx: &ToolContext,
    ) -> Result<ToolOutcome, AgentError> {
        let skill = args
            .get("skill")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| AgentError::ToolExecution {
                tool: "run_skill_script".to_string(),
                message: "missing skill name".to_string(),
            })?;
        let script = args
            .get("script")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| AgentError::ToolExecution {
                tool: "run_skill_script".to_string(),
                message: "missing script name".to_string(),
            })?;

        let Some(script_path) = resolve_skill_script(&self.skills_root, skill, script) else {
            return Ok(ToolOutcome::Completed(json!({
                "ok": false,
                "error": format!("script '{script}' not found in skill '{skill}'"),
            })));
        };
        let Some(interp) = interpreter_for_script(&script_path) else {
            return Ok(ToolOutcome::Completed(json!({
                "ok": false,
                "error": "unsupported script extension (only .py and .sh are allowed)",
            })));
        };
        let cli_args = parse_script_args(&args)?;

        let mut cmd = Command::new(interp);
        cmd.arg(&script_path).args(&cli_args);
        if let Some(batch_id) = ctx.batch_id() {
            cmd.env("INVOICE_BATCH_ID", batch_id);
        }
        let output = tokio::time::timeout(Duration::from_secs(SCRIPT_TIMEOUT_SECS), cmd.output())
            .await
            .map_err(|_| AgentError::ToolExecution {
                tool: "run_skill_script".to_string(),
                message: format!("script timed out after {SCRIPT_TIMEOUT_SECS}s"),
            })?
            .map_err(|e| AgentError::ToolExecution {
                tool: "run_skill_script".to_string(),
                message: format!("failed to launch {interp}: {e}"),
            })?;

        let (stdout, stdout_truncated) =
            truncate_utf8_bytes(&output.stdout, MAX_SCRIPT_OUTPUT_BYTES);
        let (stderr, _) = truncate_utf8_bytes(&output.stderr, MAX_SCRIPT_OUTPUT_BYTES);
        let parsed_json = (!stdout_truncated)
            .then(|| serde_json::from_str::<Value>(stdout.trim()).ok())
            .flatten();

        Ok(ToolOutcome::Completed(json!({
            "ok": output.status.success(),
            "exit_code": output.status.code(),
            "skill": skill,
            "script": script,
            "output_json": parsed_json,
            "stdout": if parsed_json.is_some() { Value::Null } else { Value::String(stdout) },
            "stderr": if stderr.trim().is_empty() { Value::Null } else { Value::String(stderr) },
            "truncated": stdout_truncated,
        })))
    }
}
