#![allow(clippy::unwrap_used)]

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use invoice_agent::tool::{ToolCall, ToolContext, ToolOutcome, ToolRegistry};
use invoice_agent::tools::{register_builtin_tools, register_ocr_fallback_tools};
use invoice_core::db::Ledger;
use invoice_core::model::{AppConfig, CompanyConfig, UserProfile};
use invoice_ingest::error::IngestError;
use invoice_ingest::ocr::OcrEngine;
use serde_json::json;
use uuid::Uuid;

struct FakeOcrEngine;

impl OcrEngine for FakeOcrEngine {
    fn name(&self) -> &'static str {
        "fake_ocr"
    }

    fn recognize_image(&self, _path: &Path) -> Result<String, IngestError> {
        Ok("示例酒店收据\n金额: USD 49.50\n日期: 2026-11-12".to_string())
    }
}

fn sample_config() -> AppConfig {
    AppConfig {
        profile: UserProfile {
            name: "测试".to_string(),
            department: "研发".to_string(),
            title: "工程师".to_string(),
        },
        company: CompanyConfig {
            buyer_name: "示例公司".to_string(),
            buyer_tax_id: "91110000000000000X".to_string(),
        },
        allowed_download_domains: vec![],
        workflow: invoice_core::model::WorkflowPreferences::default(),
    }
}

fn temp_image_file() -> PathBuf {
    let path =
        std::env::temp_dir().join(format!("invoice_ocr_test_{}.png", Uuid::new_v4().simple()));
    std::fs::write(&path, b"fake-png-bytes").unwrap();
    path
}

#[tokio::test]
async fn vision_model_excludes_ocr_image_tool_from_context() {
    let img_path = temp_image_file();
    let ledger = Arc::new(Mutex::new(Ledger::open_in_memory().unwrap()));
    let cfg = sample_config();
    let mut reg = ToolRegistry::new();
    register_builtin_tools(&mut reg, ledger, &cfg, PathBuf::from("output"), None, None);

    assert!(
        !reg.specs().iter().any(|s| s.name == "ocr_image"),
        "ocr_image must not be registered when model supports vision"
    );

    let ToolOutcome::Completed(out) = reg
        .dispatch(
            &ToolCall {
                id: "c1".to_string(),
                name: "inspect_file".to_string(),
                arguments: json!({ "path": img_path.to_str().unwrap() }),
            },
            &ToolContext::new(),
        )
        .await
        .unwrap()
    else {
        panic!("expected Completed");
    };
    assert_eq!(out["mode"], json!("scan_image_required"));
    let _ = std::fs::remove_file(&img_path);
}

#[tokio::test]
async fn text_only_model_enables_transparent_ocr_and_blocks_traversal() {
    let img_path = temp_image_file();
    let ledger = Arc::new(Mutex::new(Ledger::open_in_memory().unwrap()));
    let cfg = sample_config();
    let ctx = ToolContext::new();

    let mut reg = ToolRegistry::new();
    register_builtin_tools(&mut reg, ledger, &cfg, PathBuf::from("output"), None, None);
    register_ocr_fallback_tools(&mut reg, &cfg, Arc::new(FakeOcrEngine));
    assert!(reg.specs().iter().any(|s| s.name == "ocr_image"));

    let ToolOutcome::Completed(text_inspect) = reg
        .dispatch(
            &ToolCall {
                id: "c2".to_string(),
                name: "inspect_file".to_string(),
                arguments: json!({ "path": img_path.to_str().unwrap() }),
            },
            &ctx,
        )
        .await
        .unwrap()
    else {
        panic!("expected Completed");
    };
    assert_eq!(text_inspect["mode"], json!("ocr_raw_text"));
    assert!(
        text_inspect["untrusted_data"]
            .as_str()
            .unwrap()
            .contains("USD 49.50")
    );

    let ToolOutcome::Completed(direct_ocr) = reg
        .dispatch(
            &ToolCall {
                id: "c3".to_string(),
                name: "ocr_image".to_string(),
                arguments: json!({ "path": img_path.to_str().unwrap() }),
            },
            &ctx,
        )
        .await
        .unwrap()
    else {
        panic!("expected Completed");
    };
    assert_eq!(direct_ocr["mode"], json!("local_ocr"));
    assert!(
        direct_ocr["untrusted_data"]
            .as_str()
            .unwrap()
            .contains("示例酒店收据")
    );

    let traversal = reg
        .dispatch(
            &ToolCall {
                id: "c4".to_string(),
                name: "ocr_image".to_string(),
                arguments: json!({ "path": "../Cargo.toml" }),
            },
            &ctx,
        )
        .await;
    assert!(traversal.is_err());

    let _ = std::fs::remove_file(&img_path);
}
