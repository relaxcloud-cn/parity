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
