use std::collections::VecDeque;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use invoice_agent::agui::{AgUiEvent, EventSink};
use invoice_agent::compaction::{
    CompactionConfig, compact_if_needed, find_cut_point, micro_compact_messages,
};
use invoice_agent::error::AgentError;
use invoice_agent::llm::{LlmClient, LlmResponse, Message, Role};
use invoice_agent::runtime::{AgentRuntime, AgentSession, RunStatus};
use invoice_agent::steering::SteeringHandle;
use invoice_agent::tool::{
    AgentTool, ToolCall, ToolContext, ToolOutcome, ToolPermission, ToolRegistry, ToolSpec,
};
use invoice_agent::truncate::{
    ArtifactStore, ReadArtifactTool, TruncationLimit, truncate_head, truncate_tail,
};
use serde_json::{Value, json};
use uuid::Uuid;

struct NoopSink;
impl EventSink for NoopSink {
    fn emit(&self, _event: AgUiEvent) {}
}

type ScriptStep = Box<dyn FnOnce(&[Message]) -> LlmResponse + Send>;

struct ScriptedLlm {
    steps: Mutex<VecDeque<ScriptStep>>,
}

impl ScriptedLlm {
    fn new(steps: Vec<ScriptStep>) -> Self {
        Self {
            steps: Mutex::new(steps.into()),
        }
    }
}

#[async_trait]
impl LlmClient for ScriptedLlm {
    async fn complete(
        &self,
        messages: &[Message],
        _tools: &[ToolSpec],
    ) -> Result<LlmResponse, AgentError> {
        let step = self
            .steps
            .lock()
            .map_err(|_| AgentError::Llm("script lock poisoned".to_string()))?
            .pop_front()
            .ok_or_else(|| AgentError::Llm("unexpected extra llm call".to_string()))?;
        Ok(step(messages))
    }
}

struct BigItineraryTool;

#[async_trait]
impl AgentTool for BigItineraryTool {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: "inspect_file".to_string(),
            description: "returns a large Chinese itinerary".to_string(),
            permission: ToolPermission::ReadOnly,
            parameters_schema: json!({ "type": "object" }),
        }
    }

    async fn execute(
        &self,
        _tool_call_id: &str,
        _args: Value,
        _ctx: &ToolContext,
    ) -> Result<ToolOutcome, AgentError> {
        let mut lines = Vec::new();
        for i in 1..=120 {
            if i == 95 {
                lines
                    .push("第95行 关键行程 发票号:261199990001 金额:167.90元 首都机场".to_string());
            } else {
                lines.push(format!(
                    "第{i}行 常规出行明细 北京市朝阳区 测试数据填充字段"
                ));
            }
        }
        Ok(ToolOutcome::Completed(json!({
            "file": "didi_itinerary.pdf",
            "raw_text": lines.join("\n"),
        })))
    }
}

struct TriggerSteeringTool {
    steering: SteeringHandle,
    mode: &'static str,
    executed: Arc<AtomicUsize>,
}

#[async_trait]
impl AgentTool for TriggerSteeringTool {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: self.mode.to_string(),
            description: "triggers steering or abort".to_string(),
            permission: ToolPermission::ReadOnly,
            parameters_schema: json!({ "type": "object" }),
        }
    }

    async fn execute(
        &self,
        _tool_call_id: &str,
        _args: Value,
        _ctx: &ToolContext,
    ) -> Result<ToolOutcome, AgentError> {
        self.executed.fetch_add(1, Ordering::SeqCst);
        match self.mode {
            "steer_trigger" => self.steering.steer("中途纠偏：只处理差旅票"),
            "abort_trigger" => self.steering.abort("用户点击停止"),
            _ => {}
        }
        Ok(ToolOutcome::Completed(json!({ "ok": true })))
    }
}

#[test]
fn truncate_head_and_tail_preserve_utf8_boundaries() {
    let cn = "中文测试字符".repeat(20);
    let lim = TruncationLimit {
        max_lines: 5,
        max_bytes: 19,
    };
    let head = truncate_head(&cn, lim);
    assert!(head.truncated && head.output_bytes <= 19);
    let tail = truncate_tail(&cn, lim);
    assert!(tail.truncated && tail.output_bytes <= 19);
}

#[tokio::test]
async fn large_tool_output_offloads_to_artifact_and_recovers_via_read_artifact_grep() {
    let dir = std::env::temp_dir().join(format!("invoice-agent-art-{}", Uuid::new_v4().simple()));
    let store = Arc::new(
        ArtifactStore::new(dir.join("artifacts")).with_limit(TruncationLimit {
            max_lines: 20,
            max_bytes: 800,
        }),
    );

    let mut registry = ToolRegistry::new();
    registry.register(Arc::new(BigItineraryTool));
    registry.register(Arc::new(ReadArtifactTool::new(Arc::clone(&store))));

    let llm = Arc::new(ScriptedLlm::new(vec![
        Box::new(|_| LlmResponse {
            usage: None,
            content: None,
            tool_calls: vec![ToolCall {
                id: "call_big".to_string(),
                name: "inspect_file".to_string(),
                arguments: json!({}),
            }],
        }),
        Box::new(|msgs| {
            let tool_msg = msgs.last().expect("tool msg");
            let parsed: Value = serde_json::from_str(&tool_msg.content).expect("envelope json");
            assert_eq!(parsed["truncated"], true);
            let art_id = parsed["artifact_id"]
                .as_str()
                .expect("artifact_id")
                .to_string();
            // 原始第 95 行被截断，不在 preview 里，触发 Agent 用 read_artifact(grep) 恢复
            assert!(
                !parsed["preview"]
                    .as_str()
                    .unwrap_or("")
                    .contains("261199990001")
            );
            LlmResponse {
                usage: None,
                content: None,
                tool_calls: vec![ToolCall {
                    id: "call_read".to_string(),
                    name: "read_artifact".to_string(),
                    arguments: json!({
                        "artifact_id": art_id,
                        "grep": "261199990001"
                    }),
                }],
            }
        }),
        Box::new(|msgs| {
            let recovered = msgs.last().expect("recovered msg");
            assert!(recovered.content.contains("261199990001"));
            assert!(recovered.content.contains("167.90"));
            LlmResponse {
                usage: None,
                content: Some("已恢复第95行发票号 261199990001，金额 167.90 元。".to_string()),
                tool_calls: vec![],
            }
        }),
    ]));

    let runtime = AgentRuntime::new(llm, registry).with_artifact_store(Arc::clone(&store));
    let mut session = AgentSession::new("system", 6);
    let status = runtime
        .start_turn(&mut session, "读取超长行程单", &NoopSink)
        .await
        .expect("run ok");

    assert!(matches!(status, RunStatus::Completed { .. }));
    // 路径穿越必须被拒绝
    assert!(store.read_slice("../etc/passwd", 1, 10, None).is_err());
}

#[tokio::test]
async fn compaction_never_splits_tool_pairs_and_preserves_deterministic_invoice_facts() {
    let mut messages = vec![
        Message::system("sys prompt"),
        Message::user("开始处理 10 月份发票"),
        Message::assistant(
            "查询账本",
            vec![ToolCall {
                id: "c1".to_string(),
                name: "ledger_upsert".to_string(),
                arguments: json!({}),
            }],
        ),
        Message::tool_result(
            "c1",
            json!({
                "invoice_number": "26119121164000191104",
                "artifact_id": "run_1/c1",
                "padding": "x".repeat(2000),
            })
            .to_string(),
        ),
        Message::assistant(
            "校验审批令牌",
            vec![ToolCall {
                id: "c2".to_string(),
                name: "show_card".to_string(),
                arguments: json!({}),
            }],
        ),
        Message::tool_result(
            "c2",
            json!({
                "approval_card_token": "tok_must_keep",
                "padding": "y".repeat(2000),
            })
            .to_string(),
        ),
        Message::user("继续处理下一张"),
        Message::assistant("好的，正在处理。", vec![]),
    ];

    // 1. 合法切分点绝不能落在 Role::Tool 上
    let cut = find_cut_point(&messages, 100).expect("cut point");
    assert_ne!(messages[cut].role, Role::Tool);

    // 2. L1 微压缩：折叠旧的大工具输出，但绝不折叠含 approval_card_token 的工具输出
    let cfg = CompactionConfig {
        enabled: true,
        context_window_tokens: 400,
        reserve_tokens: 100,
        keep_recent_tokens: 40,
        micro_compact_keep_recent_tools: 0,
        micro_compact_min_bytes: 500,
    };
    let folded = micro_compact_messages(&mut messages, cfg);
    assert_eq!(folded, 1);
    assert!(messages[3].content.starts_with("[micro-compacted:"));
    assert!(messages[3].content.contains("artifact_id=run_1/c1"));
    assert!(messages[5].content.contains("approval_card_token"));

    // 3. L2 预算压缩：保留 system prompt，并确定性附上被压掉区间的工具/票据事实
    let llm = ScriptedLlm::new(vec![Box::new(|_| LlmResponse {
        usage: None,
        content: Some(
            "## Goal\n处理 10 月发票\n## Progress\n### Done\n- [x] 已入账 1 张".to_string(),
        ),
        tool_calls: vec![],
    })]);

    let report = compact_if_needed(&mut messages, &llm, cfg)
        .await
        .expect("compact ok");
    assert!(report.llm_compacted);
    assert_eq!(messages[0].role, Role::System);
    assert!(messages[1].content.starts_with("[COMPACTION_CHECKPOINT]"));
    assert!(messages[1].content.contains("ledger_upsert"));
    assert!(report.tokens_after < report.tokens_before);
}

#[tokio::test]
async fn steering_redirects_mid_turn_and_follow_up_runs_after_completion() {
    let steering = SteeringHandle::new();
    let executed = Arc::new(AtomicUsize::new(0));
    let mut registry = ToolRegistry::new();
    registry.register(Arc::new(TriggerSteeringTool {
        steering: steering.clone(),
        mode: "steer_trigger",
        executed: Arc::clone(&executed),
    }));

    // 提前排队一条 Follow-Up，应在自然收尾时才触发
    steering.follow_up("补充任务：顺便检查是否有重复票");

    let llm = Arc::new(ScriptedLlm::new(vec![
        Box::new(|_| LlmResponse {
            usage: None,
            content: None,
            tool_calls: vec![ToolCall {
                id: "c_steer".to_string(),
                name: "steer_trigger".to_string(),
                arguments: json!({}),
            }],
        }),
        Box::new(|msgs| {
            // 工具刚执行完，Steering 必须已立刻注入到最后一条消息
            assert_eq!(msgs.last().expect("last").role, Role::User);
            assert!(msgs.last().expect("last").content.contains("只处理差旅票"));
            LlmResponse {
                usage: None,
                content: Some("已按中途纠偏只处理差旅票。".to_string()),
                tool_calls: vec![],
            }
        }),
        Box::new(|msgs| {
            // 上一轮无 tool_calls，触发 Follow-Up 队列
            assert!(
                msgs.last()
                    .expect("last")
                    .content
                    .contains("检查是否有重复票")
            );
            LlmResponse {
                usage: None,
                content: Some("重复票检查完成，无冲突。".to_string()),
                tool_calls: vec![],
            }
        }),
    ]));

    let runtime = AgentRuntime::new(llm, registry).with_steering(steering);
    let mut session = AgentSession::new("system", 6);
    let status = runtime
        .start_turn(&mut session, "开始报销对账", &NoopSink)
        .await
        .expect("run ok");

    match status {
        RunStatus::Completed { final_message } => {
            assert!(final_message.contains("重复票检查完成"));
        }
        other => panic!("expected completed, got {other:?}"),
    }
    assert_eq!(executed.load(Ordering::SeqCst), 1);
}

#[tokio::test]
async fn mid_batch_abort_backfills_synthetic_tool_results_so_session_stays_valid() {
    let steering = SteeringHandle::new();
    let executed = Arc::new(AtomicUsize::new(0));
    let mut registry = ToolRegistry::new();
    registry.register(Arc::new(TriggerSteeringTool {
        steering: steering.clone(),
        mode: "abort_trigger",
        executed: Arc::clone(&executed),
    }));
    registry.register(Arc::new(TriggerSteeringTool {
        steering: steering.clone(),
        mode: "second_tool",
        executed: Arc::clone(&executed),
    }));

    let llm = Arc::new(ScriptedLlm::new(vec![
        Box::new(|_| LlmResponse {
            usage: None,
            content: None,
            tool_calls: vec![
                ToolCall {
                    id: "c_first".to_string(),
                    name: "abort_trigger".to_string(),
                    arguments: json!({}),
                },
                ToolCall {
                    id: "c_second".to_string(),
                    name: "second_tool".to_string(),
                    arguments: json!({}),
                },
            ],
        }),
        // 恢复后可以继续正常对话
        Box::new(|msgs| {
            assert!(msgs.iter().any(|m| {
                m.role == Role::Tool
                    && m.tool_call_id.as_deref() == Some("c_second")
                    && m.content.contains("\"aborted\":true")
            }));
            LlmResponse {
                usage: None,
                content: Some("已从中断处恢复完成。".to_string()),
                tool_calls: vec![],
            }
        }),
    ]));

    let runtime = AgentRuntime::new(llm, registry).with_steering(steering.clone());
    let mut session = AgentSession::new("system", 6);
    let status = runtime
        .start_turn(&mut session, "批量处理", &NoopSink)
        .await
        .expect("abort should be clean ok");

    assert_eq!(
        status,
        RunStatus::Aborted {
            reason: "用户点击停止".to_string()
        }
    );
    // 第二个工具绝不能被执行，但必须补齐合成 tool_result
    assert_eq!(executed.load(Ordering::SeqCst), 1);

    // 清除中断标志后可无缝续跑
    steering.reset_abort();
    let resumed = runtime
        .start_turn(&mut session, "继续完成", &NoopSink)
        .await
        .expect("resume ok");
    assert!(matches!(resumed, RunStatus::Completed { .. }));
}

#[tokio::test]
async fn steering_queued_during_text_only_step_is_not_dropped() {
    let steering = SteeringHandle::new();
    let st_clone = steering.clone();
    let llm = Arc::new(ScriptedLlm::new(vec![
        Box::new(move |_| {
            st_clone.steer("这笔行程属于团队建设费用");
            LlmResponse {
                usage: None,
                content: Some("上一笔已处理完毕。".to_string()),
                tool_calls: vec![],
            }
        }),
        Box::new(|msgs| {
            assert!(
                msgs.iter()
                    .any(|m| m.role == Role::User && m.content.contains("团队建设费用")),
                "steering queued during final text step must be drained before RunFinished"
            );
            LlmResponse {
                usage: None,
                content: Some("已收到并更新为团队建设费用。".to_string()),
                tool_calls: vec![],
            }
        }),
    ]));

    let runtime = AgentRuntime::new(llm, ToolRegistry::new()).with_steering(steering);
    let mut session = AgentSession::new("system", 6);
    let status = runtime
        .start_turn(&mut session, "请修正第一笔摘要", &NoopSink)
        .await
        .expect("turn ok");

    assert_eq!(
        status,
        RunStatus::Completed {
            final_message: "已收到并更新为团队建设费用。".to_string()
        }
    );
    assert_eq!(session.step_count, 2);
}
