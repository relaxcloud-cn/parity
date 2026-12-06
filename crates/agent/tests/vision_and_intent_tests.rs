#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use invoice_agent::agui::{AgUiCard, AgUiEvent, CardType, EventSink};
use invoice_agent::error::AgentError;
use invoice_agent::llm::{LlmClient, LlmResponse, Message, Role};
use invoice_agent::runtime::{AgentRuntime, AgentSession, RunStatus};
use invoice_agent::skills::{
    build_progressive_system_prompt, build_system_prompt, discover_skill_catalog, load_all_skills,
};
use invoice_agent::tool::{AgentTool, ToolCall, ToolContext, ToolOutcome, ToolRegistry, ToolSpec};
use invoice_agent::tools::skill_tools::LoadSkillTool;
use invoice_agent::vision::{
    VisionSupport, infer_vision_support, is_vision_rejection_error, parse_vision_override,
    serialize_user_content,
};
use serde_json::json;

struct NoopSink;
impl EventSink for NoopSink {
    fn emit(&self, _event: AgUiEvent) {}
}

struct CaptureLlm {
    captured: Arc<Mutex<Vec<Vec<Message>>>>,
}

#[async_trait]
impl LlmClient for CaptureLlm {
    async fn complete(
        &self,
        messages: &[Message],
        _tools: &[ToolSpec],
    ) -> Result<LlmResponse, AgentError> {
        self.captured.lock().unwrap().push(messages.to_vec());
        Ok(LlmResponse {
            content: Some("好的，直接回答你的新问题。".to_string()),
            tool_calls: Vec::new(),
            usage: None,
        })
    }
}

#[test]
fn vision_inference_distinguishes_text_only_vision_and_auto_models() {
    assert_eq!(
        infer_vision_support("deepseek-chat"),
        VisionSupport::Unsupported
    );
    assert_eq!(
        infer_vision_support("deepseek-reasoner"),
        VisionSupport::Unsupported
    );
    assert_eq!(infer_vision_support("o1-mini"), VisionSupport::Unsupported);
    assert_eq!(
        infer_vision_support("qwen2.5-coder-32b"),
        VisionSupport::Unsupported
    );

    assert_eq!(
        infer_vision_support("gpt-4o-mini"),
        VisionSupport::Supported
    );
    assert_eq!(
        infer_vision_support("claude-sonnet-4-5"),
        VisionSupport::Supported
    );
    assert_eq!(
        infer_vision_support("gemini-2.5-pro"),
        VisionSupport::Supported
    );
    assert_eq!(
        infer_vision_support("qwen2.5-vl-72b"),
        VisionSupport::Supported
    );

    assert_eq!(infer_vision_support("auto/swe-2-1"), VisionSupport::Auto);
    assert_eq!(
        parse_vision_override(Some("false")),
        Some(VisionSupport::Unsupported)
    );
    assert_eq!(
        parse_vision_override(Some("true")),
        Some(VisionSupport::Supported)
    );
}

#[test]
fn vision_fallback_serializes_clear_notice_and_detects_rejection_errors() {
    let msg = Message::user_with_images(
        "帮我看看这张图",
        vec!["data/uploads/abc_receipt.png".to_string()],
    );
    let degraded = serialize_user_content(&msg, false, "deepseek-chat");
    let text = degraded.as_str().expect("degraded content must be string");
    assert!(text.contains("帮我看看这张图"));
    assert!(text.contains("abc_receipt.png"));
    assert!(text.contains("不支持直接读取图片内容"));

    assert!(is_vision_rejection_error(
        400,
        r#"{"error":{"message":"unknown variant `image_url`, expected `text`"}}"#
    ));
    assert!(is_vision_rejection_error(
        422,
        "Model deepseek-chat does not support image input"
    ));
    assert!(!is_vision_rejection_error(500, "internal server error"));
}

#[tokio::test]
async fn new_user_message_while_suspended_backfills_synthetic_tool_result() {
    let captured = Arc::new(Mutex::new(Vec::new()));
    let llm = Arc::new(CaptureLlm {
        captured: Arc::clone(&captured),
    });
    let runtime = AgentRuntime::new(llm, ToolRegistry::new());

    let mut session = AgentSession::new("system", 4);
    session.messages.push(Message::user("帮我整理发票"));
    session.messages.push(Message::assistant(
        "",
        vec![ToolCall {
            id: "call_card_1".to_string(),
            name: "show_card".to_string(),
            arguments: json!({"card_type": "classify_confirm"}),
        }],
    ));
    session.status = RunStatus::Suspended {
        pending_card: AgUiCard {
            card_id: "card_1".to_string(),
            tool_call_id: "call_card_1".to_string(),
            card_type: CardType::ClassifyConfirm,
            title: "确认归类".to_string(),
            payload: json!({}),
        },
    };

    let status = runtime
        .start_turn(
            &mut session,
            "先别管那张卡片，告诉我目前一共多少钱？",
            &NoopSink,
        )
        .await
        .expect("turn should succeed cleanly");
    assert!(matches!(status, RunStatus::Completed { .. }));

    let seen = captured.lock().unwrap();
    let msgs = &seen[0];
    // Order must be: system, user1, assistant(tool_calls), tool(synthetic), user2
    assert_eq!(msgs.len(), 5);
    assert_eq!(msgs[3].role, Role::Tool);
    assert_eq!(msgs[3].tool_call_id.as_deref(), Some("call_card_1"));
    assert!(msgs[3].content.contains("superseded_by_user_message"));
    assert_eq!(msgs[4].role, Role::User);
    assert!(msgs[4].content.contains("一共多少钱"));
}

#[tokio::test]
async fn progressive_skill_loading_keeps_system_prompt_lean_and_loads_on_demand() {
    let skills_root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../skills");
    let catalog = discover_skill_catalog(&skills_root);
    assert!(catalog.len() >= 8, "expected all domain skills in catalog");
    assert!(catalog.iter().any(|s| s.name == "batch-kickoff"));

    let progressive = build_progressive_system_prompt(&[], &catalog);
    let legacy_full = build_system_prompt(&[], &load_all_skills(&skills_root));
    assert!(
        progressive.len() * 2 < legacy_full.len(),
        "progressive prompt ({}) should be less than half of full inline prompt ({})",
        progressive.len(),
        legacy_full.len()
    );
    assert!(progressive.contains("<available_skills>"));
    assert!(progressive.contains("<name>batch-kickoff</name>"));
    assert!(
        !progressive.contains("<name>approval-history-bootstrap</name>"),
        "disable-model-invocation skill should be hidden from automatic catalog"
    );
    assert!(!progressive.contains("## 适用场景"));

    let tool = LoadSkillTool::new(skills_root);
    let ctx = ToolContext::new();
    let res = tool
        .execute("call_1", json!({ "name": "batch-kickoff" }), &ctx)
        .await
        .expect("load_skill should succeed");
    let ToolOutcome::Completed(val) = res else {
        panic!("expected Completed outcome");
    };
    assert!(
        val["content"]
            .as_str()
            .unwrap()
            .contains("新建批次主动引导与范围执行剧本")
    );
    assert!(
        val["scripts"]
            .as_array()
            .unwrap()
            .iter()
            .any(|s| s.as_str() == Some("skills/batch-kickoff/scripts/batch_context.py"))
    );

    // Path traversal must be rejected safely
    let bad = tool
        .execute("call_2", json!({ "name": "../Cargo.toml" }), &ctx)
        .await
        .expect("bad skill name returns structured not-found");
    let ToolOutcome::Completed(bad_val) = bad else {
        panic!("expected Completed");
    };
    assert!(bad_val.get("error").is_some());
}

struct StubMailSource;

#[async_trait]
impl invoice_core::model::InvoiceSource for StubMailSource {
    fn name(&self) -> &'static str {
        "stub_mail"
    }

    async fn search_messages(
        &self,
        _query: &invoice_core::model::MailSearchQuery,
    ) -> anyhow::Result<Vec<invoice_core::model::MailSummary>> {
        Ok(vec![])
    }

    async fn read_message(
        &self,
        _message_id: &str,
    ) -> anyhow::Result<invoice_core::model::MailDetail> {
        Err(anyhow::anyhow!("unused"))
    }
}

struct InspectingLlm {
    step: std::sync::Mutex<usize>,
}

#[async_trait]
impl invoice_agent::llm::LlmClient for InspectingLlm {
    async fn complete(
        &self,
        messages: &[invoice_agent::llm::Message],
        tools: &[invoice_agent::tool::ToolSpec],
    ) -> Result<invoice_agent::llm::LlmResponse, invoice_agent::error::AgentError> {
        let mut step = self.step.lock().unwrap();
        let current = *step;
        *step += 1;
        let has_mail = tools.iter().any(|t| t.name == "mail_search");
        match current {
            0 => {
                assert!(!has_mail, "mail_search must not be registered before auth");
                assert!(
                    !tools.iter().any(|t| matches!(
                        t.name.as_str(),
                        "mail_read"
                            | "approval_history_sync"
                            | "approval_template_inspect"
                            | "approval_submit"
                            | "fetch_url"
                    )),
                    "unavailable tools must not be exposed in context"
                );
                assert!(messages[0].content.contains("当前未连接企业邮箱"));
                assert!(
                    !messages[0]
                        .content
                        .contains("<name>cloud-invoice-links</name>"),
                    "mail-only skill must be hidden before feishu mail is connected"
                );
                Ok(invoice_agent::llm::LlmResponse {
                    usage: None,
                    content: None,
                    tool_calls: vec![invoice_agent::tool::ToolCall {
                        id: "tc_auth".to_string(),
                        name: "show_card".to_string(),
                        arguments: json!({
                            "card_id": "card_feishu_1",
                            "card_type": "feishu_auth",
                            "title": "连接飞书以同步企业邮箱发票",
                            "payload": { "failedTool": "mail_search", "notConnected": true }
                        }),
                    }],
                })
            }
            1 => {
                assert!(
                    has_mail,
                    "mail_search must be dynamically mounted after auth"
                );
                assert!(messages[0].content.contains("企业邮箱已连接"));
                assert!(
                    messages[0]
                        .content
                        .contains("<name>cloud-invoice-links</name>"),
                    "mail-only skill must be hot-injected after feishu mail is connected"
                );
                Ok(invoice_agent::llm::LlmResponse {
                    usage: None,
                    content: None,
                    tool_calls: vec![invoice_agent::tool::ToolCall {
                        id: "tc_mail".to_string(),
                        name: "mail_search".to_string(),
                        arguments: json!({ "folder": "invoce" }),
                    }],
                })
            }
            _ => Ok(invoice_agent::llm::LlmResponse {
                usage: None,
                content: Some("已完成邮箱检索。".to_string()),
                tool_calls: vec![],
            }),
        }
    }
}

fn build_test_runtime(
    llm: Arc<dyn invoice_agent::llm::LlmClient>,
    ledger: &Arc<std::sync::Mutex<invoice_core::db::Ledger>>,
    mail: Option<Arc<dyn invoice_core::model::InvoiceSource>>,
) -> invoice_agent::runtime::AgentRuntime {
    let cfg = invoice_core::model::AppConfig {
        profile: invoice_core::model::UserProfile {
            name: "测试".to_string(),
            department: "研发".to_string(),
            title: "工程师".to_string(),
        },
        company: invoice_core::model::CompanyConfig {
            buyer_name: "示例公司".to_string(),
            buyer_tax_id: "91110000000000000X".to_string(),
        },
        allowed_download_domains: vec![],
        workflow: invoice_core::model::WorkflowPreferences::default(),
    };
    let mut reg = invoice_agent::tool::ToolRegistry::new();
    invoice_agent::tools::register_builtin_tools(
        &mut reg,
        Arc::clone(ledger),
        &cfg,
        PathBuf::from("output"),
        mail,
        None,
    );
    invoice_agent::runtime::AgentRuntime::new(llm, reg)
}

#[tokio::test]
async fn feishu_auth_card_dynamically_mounts_mail_search_into_active_session() {
    use invoice_agent::agui::{CardAction, CardType, VecEventSink};
    use invoice_agent::runtime::{AgentSession, RunStatus};
    use invoice_agent::skills::{PromptCapabilities, build_progressive_system_prompt_with_caps};

    let ledger = Arc::new(std::sync::Mutex::new(
        invoice_core::db::Ledger::open_in_memory().unwrap(),
    ));
    let llm: Arc<dyn invoice_agent::llm::LlmClient> = Arc::new(InspectingLlm {
        step: std::sync::Mutex::new(0),
    });

    let skills_root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../skills");
    let catalog = invoice_agent::skills::discover_skill_catalog(&skills_root);

    let rt_before = build_test_runtime(Arc::clone(&llm), &ledger, None);
    let mut session = AgentSession::new(
        build_progressive_system_prompt_with_caps(
            &[],
            &catalog,
            PromptCapabilities {
                has_feishu_mail: false,
                has_feishu_approval: false,
                ..PromptCapabilities::default()
            },
        ),
        8,
    );
    let sink = VecEventSink::new();

    let status = rt_before
        .start_turn(&mut session, "帮我查一下企业邮箱里的发票", &sink)
        .await
        .unwrap();
    let RunStatus::Suspended { pending_card: card } = status else {
        panic!("expected Suspended with feishu_auth card, got {status:?}");
    };
    assert_eq!(card.card_type, CardType::FeishuAuth);

    let rt_after = build_test_runtime(llm, &ledger, Some(Arc::new(StubMailSource)));
    session.refresh_system_prompt(build_progressive_system_prompt_with_caps(
        &[],
        &catalog,
        PromptCapabilities {
            has_feishu_mail: true,
            has_feishu_approval: false,
            ..PromptCapabilities::default()
        },
    ));

    let done = rt_after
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
        done,
        RunStatus::Completed {
            final_message: "已完成邮箱检索。".to_string()
        }
    );
}
