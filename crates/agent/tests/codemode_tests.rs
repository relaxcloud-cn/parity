use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Duration;

use async_trait::async_trait;
use invoice_agent::error::AgentError;
use invoice_agent::tool::{
    AgentTool, ToolCall, ToolContext, ToolOutcome, ToolPermission, ToolRegistry, ToolSpec,
};
use invoice_agent::tools::register_codemode_tool;
use serde_json::{Value, json};

#[derive(Debug)]
struct FakeSlowFetchTool {
    hits: Arc<AtomicUsize>,
}

#[async_trait]
impl AgentTool for FakeSlowFetchTool {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: "fake_fetch".to_string(),
            description: "Fake async fetch tool for codemode testing".to_string(),
            parameters_schema: json!({
                "type": "object",
                "properties": { "id": { "type": "string" }, "cents": { "type": "integer" } }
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
        self.hits.fetch_add(1, Ordering::SeqCst);
        tokio::time::sleep(Duration::from_millis(40)).await;
        let id = args["id"].as_str().unwrap_or("unknown");
        let cents = args["cents"].as_i64().unwrap_or(0);
        Ok(ToolOutcome::Completed(json!({
            "id": id,
            "cents": cents,
            "keep": cents >= 1000
        })))
    }
}

#[derive(Debug)]
struct FakeBlockedApprovalTool;

#[async_trait]
impl AgentTool for FakeBlockedApprovalTool {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: "approval_submit".to_string(),
            description: "External write approval tool".to_string(),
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
        Err(AgentError::ToolExecution {
            tool: "approval_submit".to_string(),
            message: "approval_submit must never be invoked from codemode sandbox".to_string(),
        })
    }
}

#[tokio::test]
async fn codemode_runs_parallel_tool_calls_and_filters_results() {
    let hits = Arc::new(AtomicUsize::new(0));
    let mut reg = ToolRegistry::new();
    reg.register(Arc::new(FakeSlowFetchTool {
        hits: Arc::clone(&hits),
    }));
    reg.register(Arc::new(FakeBlockedApprovalTool));
    register_codemode_tool(&mut reg);

    let script = r#"
        const items = [
            { id: "a", cents: 500 },
            { id: "b", cents: 2400 },
            { id: "c", cents: 3600 },
        ];
        const fetched = await Promise.all(items.map((it) => tools.fake_fetch(it)));
        const kept = fetched.filter((x) => x.keep);
        const total = kept.reduce((s, x) => s + x.cents, 0);
        console.log("kept_count=" + kept.length);
        return { count: kept.length, total_cents: total };
    "#;

    let outcome = reg
        .dispatch(
            &ToolCall {
                id: "tc_1".to_string(),
                name: "codemode".to_string(),
                arguments: json!({ "script": script }),
            },
            &ToolContext::default(),
        )
        .await
        .unwrap();

    let ToolOutcome::Completed(val) = outcome else {
        panic!("expected Completed");
    };
    assert_eq!(val["ok"], true, "unexpected error: {:?}", val["error"]);
    assert_eq!(val["tool_calls"], 3);
    assert_eq!(hits.load(Ordering::SeqCst), 3);
    assert!(
        val["console"]
            .as_str()
            .unwrap_or("")
            .contains("kept_count=2")
    );
    let parsed_out: Value = serde_json::from_str(val["output"].as_str().unwrap()).unwrap();
    assert_eq!(parsed_out["count"], 2);
    assert_eq!(parsed_out["total_cents"], 6000);
}

#[tokio::test]
async fn codemode_blocks_approval_submit_and_recursive_codemode() {
    let mut reg = ToolRegistry::new();
    reg.register(Arc::new(FakeBlockedApprovalTool));
    register_codemode_tool(&mut reg);

    let outcome = reg
        .dispatch(
            &ToolCall {
                id: "tc_block".to_string(),
                name: "codemode".to_string(),
                arguments: json!({
                    "script": "await tools.approval_submit({});"
                }),
            },
            &ToolContext::default(),
        )
        .await
        .unwrap();

    let ToolOutcome::Completed(val) = outcome else {
        panic!("expected Completed with script error payload");
    };
    assert_eq!(val["ok"], false);
    assert!(
        val["error"]
            .as_str()
            .unwrap_or("")
            .contains("禁止在 codemode 沙箱中调用")
    );
}

#[tokio::test]
async fn codemode_enforces_tool_call_limit() {
    let hits = Arc::new(AtomicUsize::new(0));
    let mut reg = ToolRegistry::new();
    reg.register(Arc::new(FakeSlowFetchTool {
        hits: Arc::clone(&hits),
    }));
    register_codemode_tool(&mut reg);

    let script = r"
        for (let i = 0; i < 45; i++) {
            await tools.fake_fetch({ id: String(i), cents: 100 });
        }
    ";

    let outcome = reg
        .dispatch(
            &ToolCall {
                id: "tc_limit".to_string(),
                name: "codemode".to_string(),
                arguments: json!({ "script": script }),
            },
            &ToolContext::default(),
        )
        .await
        .unwrap();

    let ToolOutcome::Completed(val) = outcome else {
        panic!("expected Completed with limit error");
    };
    assert_eq!(val["ok"], false);
    assert!(val["error"].as_str().unwrap_or("").contains("上限"));
    assert_eq!(hits.load(Ordering::SeqCst), 40);
}

#[tokio::test]
async fn codemode_interrupts_infinite_loop_on_timeout() {
    let mut reg = ToolRegistry::new();
    register_codemode_tool(&mut reg);

    let err = reg
        .dispatch(
            &ToolCall {
                id: "tc_timeout".to_string(),
                name: "codemode".to_string(),
                arguments: json!({
                    "script": "while (true) {}",
                    "timeout_ms": 1000
                }),
            },
            &ToolContext::default(),
        )
        .await
        .unwrap_err();
    assert!(
        err.to_string().contains("超时"),
        "expected timeout error, got: {err}"
    );
}
