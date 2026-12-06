#![allow(clippy::unwrap_used)]

use std::collections::VecDeque;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use invoice_agent::agui::{AgUiCard, AgUiEvent, CardAction, CardType, VecEventSink};
use invoice_agent::error::AgentError;
use invoice_agent::llm::{LlmClient, LlmResponse, Message};
use invoice_agent::runtime::{AgentRuntime, AgentSession, RunStatus};
use invoice_agent::tool::{
    AgentTool, ToolCall, ToolContext, ToolOutcome, ToolPermission, ToolRegistry, ToolSpec,
};
use serde_json::{Value, json};

type StepFn = Box<dyn FnOnce(&[Message]) -> LlmResponse + Send>;

/// 内存 Fake LLM：按脚本顺序返回响应，同时可校验收到的最后一条工具结果
struct ScriptedLlm {
    responses: Mutex<VecDeque<StepFn>>,
}

impl ScriptedLlm {
    fn from_steps(steps: Vec<StepFn>) -> Self {
        Self {
            responses: Mutex::new(steps.into()),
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
        let next = self
            .responses
            .lock()
            .unwrap()
            .pop_front()
            .ok_or_else(|| AgentError::Llm("unexpected extra LLM call".to_string()))?;
        Ok(next(messages))
    }
}

struct ShowCardTool;

#[async_trait]
impl AgentTool for ShowCardTool {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: "show_card".to_string(),
            description: "Emit an interactive AG-UI card and suspend until user clicks".to_string(),
            parameters_schema: json!({ "type": "object" }),
            permission: ToolPermission::HitlCard,
        }
    }

    async fn execute(
        &self,
        tool_call_id: &str,
        args: Value,
        _ctx: &ToolContext,
    ) -> Result<ToolOutcome, AgentError> {
        let card_type: CardType =
            serde_json::from_value(args["card_type"].clone()).unwrap_or(CardType::DuplicateAlert);
        Ok(ToolOutcome::SuspendForCard(AgUiCard {
            card_id: args["card_id"].as_str().unwrap_or("card_1").to_string(),
            tool_call_id: tool_call_id.to_string(),
            card_type,
            title: args["title"].as_str().unwrap_or("确认操作").to_string(),
            payload: args["payload"].clone(),
        }))
    }
}

struct FakeApprovalSubmitTool {
    submitted_count: Arc<AtomicUsize>,
}

#[async_trait]
impl AgentTool for FakeApprovalSubmitTool {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: "approval_submit".to_string(),
            description: "Submit reimbursement approval to external system".to_string(),
            parameters_schema: json!({ "type": "object" }),
            permission: ToolPermission::ExternalWrite,
        }
    }

    async fn execute(
        &self,
        _tool_call_id: &str,
        _args: Value,
        _ctx: &ToolContext,
    ) -> Result<ToolOutcome, AgentError> {
        self.submitted_count.fetch_add(1, Ordering::SeqCst);
        Ok(ToolOutcome::Completed(json!({
            "instance_code": "APPR-202611-999"
        })))
    }
}

#[tokio::test]
async fn show_card_suspends_persists_across_restart_and_resumes_on_click() {
    let llm = Arc::new(ScriptedLlm::from_steps(vec![
        Box::new(|_| LlmResponse {
            usage: None,
            content: Some("发现 1 张疑似重复车票，请点卡片确认。".to_string()),
            tool_calls: vec![ToolCall {
                id: "call_card_1".to_string(),
                name: "show_card".to_string(),
                arguments: json!({
                    "card_id": "dup_001",
                    "card_type": "duplicate_alert",
                    "title": "撞库预警",
                    "payload": { "matched": "APPR-202610-001" }
                }),
            }],
        }),
        Box::new(|messages| {
            let last = messages.last().unwrap();
            assert!(last.content.contains("skip_duplicate"));
            LlmResponse {
                usage: None,
                content: Some("已按你的选择跳过该重复车票。".to_string()),
                tool_calls: vec![],
            }
        }),
    ]));

    let mut registry = ToolRegistry::new();
    registry.register(Arc::new(ShowCardTool));
    let runtime = AgentRuntime::new(llm, registry);
    let sink = VecEventSink::new();
    let mut session = AgentSession::new("You are an invoice agent.", 8);

    // Act 1: 触发卡片挂起
    let status = runtime
        .start_turn(&mut session, "帮我整理 11 月发票", &sink)
        .await
        .unwrap();
    assert!(matches!(status, RunStatus::Suspended { .. }));

    // 模拟关闭桌面端再重启：序列化并反序列化 Session
    let saved_json = serde_json::to_string(&session).unwrap();
    let mut restored: AgentSession = serde_json::from_str(&saved_json).unwrap();

    // Act 2: 用户点击卡片上的「跳过」按钮恢复执行
    let final_status = runtime
        .resume_with_card_action(
            &mut restored,
            CardAction {
                card_id: "dup_001".to_string(),
                action: "skip_duplicate".to_string(),
                payload: json!({}),
            },
            &sink,
        )
        .await
        .unwrap();

    assert_eq!(
        final_status,
        RunStatus::Completed {
            final_message: "已按你的选择跳过该重复车票。".to_string()
        }
    );
    let events = sink.snapshot();
    assert!(
        events
            .iter()
            .any(|e| matches!(e, AgUiEvent::InteractiveCard { .. }))
    );
    assert!(
        events
            .iter()
            .any(|e| matches!(e, AgUiEvent::RunFinished { .. }))
    );
}

fn approval_gate_script() -> Arc<ScriptedLlm> {
    Arc::new(ScriptedLlm::from_steps(vec![
        // Step 1: 尝试绕过确认卡直接提审批
        Box::new(|_| LlmResponse {
            usage: None,
            content: None,
            tool_calls: vec![ToolCall {
                id: "call_rogue".to_string(),
                name: "approval_submit".to_string(),
                arguments: json!({ "invoice_id": "inv_1" }),
            }],
        }),
        // Step 2: 被门禁拒绝后改走 ApprovalConfirm 卡片
        Box::new(|messages| {
            assert!(
                messages
                    .last()
                    .unwrap()
                    .content
                    .contains("approval_card_token")
            );
            LlmResponse {
                usage: None,
                content: None,
                tool_calls: vec![ToolCall {
                    id: "call_confirm".to_string(),
                    name: "show_card".to_string(),
                    arguments: json!({
                        "card_id": "appr_001",
                        "card_type": "approval_confirm",
                        "title": "确认提交报销审批",
                        "payload": { "count": 1 }
                    }),
                }],
            }
        }),
        // Step 3: 拿一次性 token 连续调用 2 次（第 1 次成功，第 2 次重放必被拒）
        Box::new(|messages| {
            let parsed: Value = serde_json::from_str(&messages.last().unwrap().content).unwrap();
            let token = parsed["approval_card_token"].as_str().unwrap().to_string();
            LlmResponse {
                usage: None,
                content: None,
                tool_calls: vec![
                    ToolCall {
                        id: "call_submit_once".to_string(),
                        name: "approval_submit".to_string(),
                        arguments: json!({ "approval_card_token": token }),
                    },
                    ToolCall {
                        id: "call_submit_replay".to_string(),
                        name: "approval_submit".to_string(),
                        arguments: json!({ "approval_card_token": token }),
                    },
                ],
            }
        }),
        Box::new(|_| LlmResponse {
            usage: None,
            content: Some("已提交 1 笔审批。".to_string()),
            tool_calls: vec![],
        }),
    ]))
}

#[tokio::test]
async fn external_write_blocked_without_token_and_single_use_after_card_confirm() {
    let submitted_count = Arc::new(AtomicUsize::new(0));
    let mut registry = ToolRegistry::new();
    registry.register(Arc::new(ShowCardTool));
    registry.register(Arc::new(FakeApprovalSubmitTool {
        submitted_count: Arc::clone(&submitted_count),
    }));

    let runtime = AgentRuntime::new(approval_gate_script(), registry);
    let sink = VecEventSink::new();
    let mut session = AgentSession::new("You are an invoice agent.", 10);

    let suspended = runtime
        .start_turn(&mut session, "帮我提交报销审批", &sink)
        .await
        .unwrap();
    assert!(matches!(suspended, RunStatus::Suspended { .. }));
    assert_eq!(submitted_count.load(Ordering::SeqCst), 0);

    let completed = runtime
        .resume_with_card_action(
            &mut session,
            CardAction {
                card_id: "appr_001".to_string(),
                action: "approve_submit".to_string(),
                payload: json!({}),
            },
            &sink,
        )
        .await
        .unwrap();

    assert!(matches!(completed, RunStatus::Completed { .. }));
    assert_eq!(submitted_count.load(Ordering::SeqCst), 1);
}

struct FailingAuthMailSource;

#[async_trait]
impl invoice_core::model::InvoiceSource for FailingAuthMailSource {
    fn name(&self) -> &'static str {
        "feishu_mail"
    }

    async fn search_messages(
        &self,
        _query: &invoice_core::model::MailSearchQuery,
    ) -> anyhow::Result<Vec<invoice_core::model::MailSummary>> {
        Err(anyhow::anyhow!(
            "feishu api error (code 20064): token invalid or expired"
        ))
    }

    async fn read_message(
        &self,
        _message_id: &str,
    ) -> anyhow::Result<invoice_core::model::MailDetail> {
        Err(anyhow::anyhow!(
            "feishu api error (code 20064): token invalid or expired"
        ))
    }
}

#[tokio::test]
async fn mail_search_auth_error_emits_feishu_auth_card_and_resumes_after_qr() {
    let llm = Arc::new(ScriptedLlm::from_steps(vec![
        Box::new(|_| LlmResponse {
            usage: None,
            content: None,
            tool_calls: vec![ToolCall {
                id: "call_mail_1".to_string(),
                name: "mail_search".to_string(),
                arguments: json!({ "folder": "invoice" }),
            }],
        }),
        Box::new(|messages| {
            let last = &messages.last().unwrap().content;
            assert!(last.contains("feishu_authorized"));
            assert!(last.contains("next_step"));
            LlmResponse {
                usage: None,
                content: Some("授权已生效，已重新同步邮箱。".to_string()),
                tool_calls: vec![],
            }
        }),
    ]));

    let mut registry = ToolRegistry::new();
    registry.register(Arc::new(
        invoice_agent::tools::mail_tools::MailSearchTool::new(Arc::new(FailingAuthMailSource)),
    ));

    let runtime = AgentRuntime::new(llm, registry);
    let sink = VecEventSink::new();
    let mut session = AgentSession::new("You are an invoice agent.", 8);

    let suspended = runtime
        .start_turn(&mut session, "同步飞书邮箱发票", &sink)
        .await
        .unwrap();
    let card = match suspended {
        RunStatus::Suspended { pending_card } => pending_card,
        other => panic!("expected Suspended with FeishuAuth card, got {other:?}"),
    };
    assert_eq!(card.card_type, CardType::FeishuAuth);
    assert_eq!(card.payload["errorCode"], json!("20064"));
    assert_eq!(card.payload["failedTool"], json!("mail_search"));

    let completed = runtime
        .resume_with_card_action(
            &mut session,
            CardAction {
                card_id: card.card_id,
                action: "feishu_authorized".to_string(),
                payload: json!({ "authorized": true }),
            },
            &sink,
        )
        .await
        .unwrap();
    assert_eq!(
        completed,
        RunStatus::Completed {
            final_message: "授权已生效，已重新同步邮箱。".to_string()
        }
    );
}
