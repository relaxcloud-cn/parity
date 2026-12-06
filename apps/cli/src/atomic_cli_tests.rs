#![allow(clippy::unwrap_used)]

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use invoice_agent::error::AgentError;
use invoice_agent::tool::{AgentTool, ToolContext, ToolOutcome, ToolPermission, ToolSpec};
use invoice_core::db::Ledger;
use invoice_core::model::{
    AppConfig, CompanyConfig, UserProfile, default_allowed_download_domains,
};
use serde_json::{Value, json};
use uuid::Uuid;

use super::{
    AtomicCliEnv, BatchCommand, build_atomic_registry, execute_batch_command, execute_tool_call,
    list_tools_json, tool_schema_json,
};

struct StubExternalWriteTool;

#[async_trait]
impl AgentTool for StubExternalWriteTool {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: "stub_approval_submit".to_string(),
            description: "Stub external write tool for testing permission guard".to_string(),
            parameters_schema: json!({ "type": "object", "properties": {} }),
            permission: ToolPermission::ExternalWrite,
        }
    }

    async fn execute(
        &self,
        _tool_call_id: &str,
        _args: Value,
        _ctx: &ToolContext,
    ) -> Result<ToolOutcome, AgentError> {
        Ok(ToolOutcome::Completed(json!({ "submitted": true })))
    }
}

fn sample_cfg() -> AppConfig {
    AppConfig {
        profile: UserProfile {
            name: "测试员工".to_string(),
            department: "研发部".to_string(),
            title: "工程师".to_string(),
        },
        company: CompanyConfig {
            buyer_name: "示例科技有限公司".to_string(),
            buyer_tax_id: "91110000000000000X".to_string(),
        },
        allowed_download_domains: default_allowed_download_domains(),
        workflow: invoice_core::model::WorkflowPreferences::default(),
    }
}

fn temp_dir(prefix: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("{prefix}_{}", Uuid::new_v4().simple()));
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

#[test]
fn batch_create_and_list_persists_in_sqlite_ledger() {
    let dir = temp_dir("invoice_atomic_batch");
    let db_path = dir.join("ledger.db");
    let ledger = Arc::new(Mutex::new(Ledger::open(&db_path).unwrap()));

    let created = execute_batch_command(
        &BatchCommand::Create {
            title: Some("2026年12月示例批次".to_string()),
        },
        &ledger,
    )
    .unwrap();
    let thread_id = created["batch"]["threadId"].as_str().unwrap().to_string();
    assert_eq!(created["batch"]["title"], json!("2026年12月示例批次"));

    let listed = execute_batch_command(&BatchCommand::List, &ledger).unwrap();
    let batches = listed["batches"].as_array().unwrap();
    assert_eq!(batches.len(), 1);
    assert_eq!(batches[0]["threadId"], json!(thread_id));
    assert_eq!(batches[0]["title"], json!("2026年12月示例批次"));

    let _ = std::fs::remove_dir_all(&dir);
}

fn build_test_registry(dir: &std::path::Path) -> invoice_agent::tool::ToolRegistry {
    let db_path = dir.join("ledger.db");
    let cfg_path = dir.join("rules.yaml");
    let token_path = dir.join("feishu_token.json");
    let output_dir = dir.join("output");
    let cfg = sample_cfg();
    let dotenv = HashMap::new();
    let env = AtomicCliEnv {
        db_path: &db_path,
        config_path: &cfg_path,
        feishu_token_path: &token_path,
        output_dir: &output_dir,
        dotenv: &dotenv,
        cfg: &cfg,
    };
    let mut registry = build_atomic_registry(&env).unwrap();
    registry.register(Arc::new(StubExternalWriteTool));
    registry
}

#[tokio::test]
async fn atomic_cli_lists_schemas_and_enforces_permission_boundaries() {
    let dir = temp_dir("invoice_atomic_perms");
    let registry = build_test_registry(&dir);

    let all = list_tools_json(&registry, false);
    let tools = all["tools"].as_array().unwrap();
    assert!(!tools.iter().any(|t| t["name"] == "show_card"));
    let ext_write = tools
        .iter()
        .find(|t| t["name"] == "stub_approval_submit")
        .unwrap();
    assert_eq!(ext_write["callable"], json!(false));

    let ro = list_tools_json(&registry, true);
    let ro_tools = ro["tools"].as_array().unwrap();
    assert!(ro_tools.iter().any(|t| t["name"] == "ledger_query"));
    assert!(!ro_tools.iter().any(|t| t["name"] == "ledger_upsert"));
    assert!(!ro_tools.iter().any(|t| t["name"] == "stub_approval_submit"));

    let schema = tool_schema_json(&registry, "ledger_query").unwrap();
    assert!(schema["parametersSchema"]["properties"].is_object());
    assert!(tool_schema_json(&registry, "show_card").is_err());

    assert!(
        execute_tool_call(
            &registry,
            "ledger_upsert",
            Some("batch_alpha"),
            json!({
                "amount_cents": 100,
                "seller_name": "示例商户",
                "description": "只读拦截测试"
            }),
            true,
        )
        .await
        .is_err()
    );
    assert!(
        execute_tool_call(&registry, "show_card", None, json!({}), false)
            .await
            .is_err()
    );
    assert!(
        execute_tool_call(&registry, "stub_approval_submit", None, json!({}), false)
            .await
            .is_err()
    );

    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test]
async fn atomic_cli_tool_call_isolates_records_by_explicit_batch_id() {
    let dir = temp_dir("invoice_atomic_batch_iso");
    let registry = build_test_registry(&dir);

    let upsert_res = execute_tool_call(
        &registry,
        "ledger_upsert",
        Some("batch_alpha"),
        json!({
            "amount_cents": 12800,
            "seller_name": "示例铁路客运",
            "description": "示例市A → 示例市B 高铁票",
            "invoice_number": "26120000000000000099",
            "service_date": "2026-12-01"
        }),
        false,
    )
    .await
    .unwrap();
    assert_eq!(upsert_res["ok"], json!(true));

    let query_alpha = execute_tool_call(
        &registry,
        "ledger_query",
        Some("batch_alpha"),
        json!({}),
        true,
    )
    .await
    .unwrap();
    assert_eq!(query_alpha["result"]["count"], json!(1));

    let query_beta = execute_tool_call(
        &registry,
        "ledger_query",
        Some("batch_beta"),
        json!({}),
        true,
    )
    .await
    .unwrap();
    assert_eq!(query_beta["result"]["count"], json!(0));

    let _ = std::fs::remove_dir_all(&dir);
}
