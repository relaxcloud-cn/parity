#![allow(clippy::unwrap_used)]

use std::collections::VecDeque;
use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use invoice_agent::agui::VecEventSink;
use invoice_agent::error::AgentError;
use invoice_agent::llm::{LlmClient, LlmResponse, Message};
use invoice_agent::runtime::{AgentRuntime, AgentSession};
use invoice_agent::telemetry::TelemetrySink;
use invoice_agent::tool::{
    AgentTool, ToolCall, ToolContext, ToolOutcome, ToolPermission, ToolRegistry, ToolSpec,
};
use serde_json::{Value, json};
use uuid::Uuid;

struct TwoStepLlm {
    steps: Mutex<VecDeque<LlmResponse>>,
}

#[async_trait]
impl LlmClient for TwoStepLlm {
    async fn complete(
        &self,
        _messages: &[Message],
        _tools: &[ToolSpec],
    ) -> Result<LlmResponse, AgentError> {
        self.steps
            .lock()
            .unwrap()
            .pop_front()
            .ok_or_else(|| AgentError::Llm("no more steps".to_string()))
    }
}

struct DummyExternalWrite;

#[async_trait]
impl AgentTool for DummyExternalWrite {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: "approval_submit".to_string(),
            description: "external write".to_string(),
            parameters_schema: json!({ "type": "object" }),
            permission: ToolPermission::ExternalWrite,
        }
    }

    async fn execute(
        &self,
        _id: &str,
        _args: Value,
        _ctx: &ToolContext,
    ) -> Result<ToolOutcome, AgentError> {
        Ok(ToolOutcome::Completed(json!({ "ok": true })))
    }
}

#[tokio::test]
async fn telemetry_writes_crowdstrike_ndjson_logs_traces_and_redacts_secrets() {
    let base = std::env::temp_dir().join(format!("inv_agent_tel_{}", Uuid::new_v4().simple()));
    let log_file = base.join("logs/invoice-agent.jsonl");
    let traces_dir = base.join("traces");
    let telemetry = Arc::new(TelemetrySink::new(&log_file, &traces_dir));

    let llm = Arc::new(TwoStepLlm {
        steps: Mutex::new(VecDeque::from([
            LlmResponse {
                usage: None,
                content: None,
                tool_calls: vec![ToolCall {
                    id: "call_sec_1".to_string(),
                    name: "approval_submit".to_string(),
                    arguments: json!({ "approval_card_token": "SUPER_SECRET_TOKEN_123" }),
                }],
            },
            LlmResponse {
                usage: None,
                content: Some("已拦截未授权提交。".to_string()),
                tool_calls: vec![],
            },
        ])),
    });

    let mut registry = ToolRegistry::new();
    registry.register(Arc::new(DummyExternalWrite));
    let runtime = AgentRuntime::new(llm, registry).with_telemetry(Arc::clone(&telemetry));
    let mut session = AgentSession::new("sys", 5);
    let sink = VecEventSink::new();

    runtime
        .start_turn(&mut session, "提交审批", &sink)
        .await
        .unwrap();

    // 1. 验证 CrowdStrike 风格 NDJSON 日志与安全告警字段
    let log_raw = std::fs::read_to_string(&log_file).unwrap();
    assert!(
        !log_raw.contains("SUPER_SECRET_TOKEN_123"),
        "secret leaked in log!"
    );
    let log_rows: Vec<Value> = log_raw
        .lines()
        .map(|l| serde_json::from_str(l).unwrap())
        .collect();
    let alert = log_rows
        .iter()
        .find(|r| r["event"]["kind"] == "alert" && r["event"]["category"] == "security")
        .expect("expected CrowdStrike security alert log");
    assert_eq!(alert["event"]["outcome"], "blocked");
    assert_eq!(alert["error"]["code"], "INVALID_APPROVAL_TOKEN");
    assert_eq!(alert["trace"]["run_id"], session.run_id);

    // 2. 验证按 run_id 落盘的 Agent 轨迹与敏感字段脱敏
    let trace_raw = std::fs::read_to_string(telemetry.trace_path(&session.run_id)).unwrap();
    assert!(
        !trace_raw.contains("SUPER_SECRET_TOKEN_123"),
        "secret leaked in trace!"
    );
    assert!(trace_raw.contains("[REDACTED]"));
    let trace_rows: Vec<Value> = trace_raw
        .lines()
        .map(|l| serde_json::from_str(l).unwrap())
        .collect();
    let types: Vec<&str> = trace_rows
        .iter()
        .filter_map(|r| r["event_type"].as_str())
        .collect();
    assert_eq!(
        types,
        vec!["run_start", "llm_step", "tool_error", "llm_step", "run_end"]
    );

    let _ = std::fs::remove_dir_all(&base);
}
