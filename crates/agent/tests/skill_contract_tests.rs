#![allow(clippy::unwrap_used)]

use std::path::PathBuf;

use chrono::{NaiveDate, Utc};
use invoice_agent::skills::discover_skill_catalog;
use invoice_agent::tool::{AgentTool, ToolContext, ToolOutcome};
use invoice_agent::tools::skill_tools::{LoadSkillTool, RunSkillScriptTool};
use invoice_core::db::Ledger;
use invoice_core::model::{
    Invoice, InvoiceCategory, InvoiceStatus, InvoiceVendorKind, TaxiItineraryMeta,
};
use serde_json::json;
use uuid::Uuid;

fn skills_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../skills")
}

fn extract_backtick_paths(content: &str, prefix: &str) -> Vec<String> {
    let mut found = Vec::new();
    for segment in content.split('`').skip(1).step_by(2) {
        if let Some(rest) = segment.strip_prefix(prefix)
            && !rest.is_empty()
            && !rest.contains('<')
            && !rest.contains('*')
        {
            found.push(rest.to_string());
        }
    }
    found
}

#[test]
fn all_skills_satisfy_contract_metadata_and_asset_references() {
    let root = skills_root();
    let catalog = discover_skill_catalog(&root);
    assert!(
        catalog.len() >= 6,
        "expected at least 6 skills in skills/, found {}",
        catalog.len()
    );

    for skill in &catalog {
        assert!(
            skill.description.chars().count() >= 20,
            "skill '{}' description is too short: {}",
            skill.name,
            skill.description
        );
        let skill_dir = root.join(&skill.name);
        let md = std::fs::read_to_string(skill_dir.join("SKILL.md")).unwrap();

        for rel_ref in extract_backtick_paths(&md, "references/") {
            let path = skill_dir.join("references").join(&rel_ref);
            assert!(
                path.is_file(),
                "skill '{}' references missing file: {}",
                skill.name,
                path.display()
            );
        }
        for rel_script in extract_backtick_paths(&md, "scripts/") {
            let path = skill_dir.join("scripts").join(&rel_script);
            assert!(
                path.is_file(),
                "skill '{}' references missing script: {}",
                skill.name,
                path.display()
            );
        }
    }
}

#[tokio::test]
async fn load_skill_supports_layer2_listing_layer3_reference_and_blocks_traversal() {
    let tool = LoadSkillTool::new(skills_root());
    let ctx = ToolContext::new();

    let ToolOutcome::Completed(l2) = tool
        .execute("call_l2", json!({ "name": "reimbursement-sheets" }), &ctx)
        .await
        .unwrap()
    else {
        panic!("expected Completed");
    };
    assert!(
        l2["references"].as_array().unwrap().iter().any(
            |v| v.as_str() == Some("skills/reimbursement-sheets/references/audit-checklist.md")
        )
    );
    assert!(
        l2["scripts"]
            .as_array()
            .unwrap()
            .iter()
            .any(|v| v.as_str() == Some("skills/reimbursement-sheets/scripts/preflight_audit.py"))
    );

    let ToolOutcome::Completed(l3) = tool
        .execute(
            "call_l3",
            json!({ "name": "reimbursement-sheets", "reference": "audit-checklist.md" }),
            &ctx,
        )
        .await
        .unwrap()
    else {
        panic!("expected Completed");
    };
    assert!(l3["content"].as_str().unwrap().contains("财务高频退单雷区"));

    let ToolOutcome::Completed(bad) = tool
        .execute(
            "call_bad",
            json!({ "name": "reimbursement-sheets", "reference": "../../Cargo.toml" }),
            &ctx,
        )
        .await
        .unwrap()
    else {
        panic!("expected Completed");
    };
    assert!(bad.get("error").is_some());
}

fn seed_audit_ledger(db_path: &std::path::Path, batch_id: &str) {
    let ledger = Ledger::open(db_path).unwrap();
    let now = Utc::now();
    let didi = Invoice {
        id: Uuid::new_v4(),
        batch_id: Some(batch_id.to_string()),
        source_ref: "local:didi".to_string(),
        vendor_kind: InvoiceVendorKind::Didi,
        invoice_number: Some("26110000000000000001".to_string()),
        invoice_code: None,
        issue_date: NaiveDate::from_ymd_opt(2026, 11, 6),
        service_date: NaiveDate::from_ymd_opt(2026, 11, 5),
        amount_cents: 4500,
        tax_cents: Some(131),
        seller_name: "示例出行科技".to_string(),
        buyer_name: Some("示例公司".to_string()),
        buyer_tax_id: Some("91110000000000000X".to_string()),
        item_name: None,
        category: InvoiceCategory::Daily,
        expense_type: None,
        project_name: None,
        status: InvoiceStatus::Confirmed,
        description: "公司 → 示例高铁站".to_string(),
        file_path: "data/uploads/didi.pdf".to_string(),
        business_fingerprint: "fp_didi_1".to_string(),
        rail_meta: None,
        taxi_meta: Some(TaxiItineraryMeta {
            city: Some("示例市".to_string()),
            start_time: None,
            origin: "公司".to_string(),
            destination: "示例高铁站".to_string(),
            itinerary_pdf_path: None,
        }),
        entertainment_meta: None,
        role: invoice_core::model::InvoiceRole::Normal,
        substitute_meta: None,
        extra_attachments: Vec::new(),
        approval_instance_id: None,
        created_at: now,
    };
    let meal = Invoice {
        id: Uuid::new_v4(),
        batch_id: Some(batch_id.to_string()),
        source_ref: "local:meal".to_string(),
        vendor_kind: InvoiceVendorKind::GenericVat,
        invoice_number: Some("26110000000000000002".to_string()),
        invoice_code: None,
        issue_date: NaiveDate::from_ymd_opt(2026, 11, 8),
        service_date: NaiveDate::from_ymd_opt(2026, 11, 8),
        amount_cents: 32000,
        tax_cents: Some(1811),
        seller_name: "示例餐饮酒楼".to_string(),
        buyer_name: Some("示例公司".to_string()),
        buyer_tax_id: Some("91110000000000000X".to_string()),
        item_name: None,
        category: InvoiceCategory::Entertainment,
        expense_type: None,
        project_name: None,
        status: InvoiceStatus::Confirmed,
        description: "工作餐".to_string(),
        file_path: "data/uploads/meal.pdf".to_string(),
        business_fingerprint: "fp_meal_1".to_string(),
        rail_meta: None,
        taxi_meta: None,
        entertainment_meta: None,
        role: invoice_core::model::InvoiceRole::Normal,
        substitute_meta: None,
        extra_attachments: Vec::new(),
        approval_instance_id: None,
        created_at: now,
    };
    ledger.upsert_invoice(&didi, now).unwrap();
    ledger.upsert_invoice(&meal, now).unwrap();
}

#[tokio::test]
async fn run_skill_script_executes_parameterized_scripts_and_blocks_traversal() {
    let db_path = std::env::temp_dir().join(format!(
        "invoice_skill_audit_{}.db",
        Uuid::new_v4().simple()
    ));
    seed_audit_ledger(&db_path, "batch_test_1");

    let tool = RunSkillScriptTool::new(skills_root());
    let ctx = ToolContext::new().with_batch_id("batch_test_1");

    let ToolOutcome::Completed(audit) = tool
        .execute(
            "call_audit",
            json!({
                "skill": "reimbursement-sheets",
                "script": "preflight_audit.py",
                "args": ["--db", db_path.to_str().unwrap(), "--batch-id", "batch_test_1"]
            }),
            &ctx,
        )
        .await
        .unwrap()
    else {
        panic!("expected Completed");
    };
    assert_eq!(audit["ok"], json!(true));
    let report = &audit["output_json"];
    assert_eq!(report["readyToExport"], json!(false));
    assert_eq!(report["confirmedCount"], json!(2));
    assert_eq!(report["confirmedTotalCents"], json!(36500));
    assert!(
        report["blockers"]
            .as_array()
            .unwrap()
            .iter()
            .any(|b| b["code"] == "INCOMPLETE_ENTERTAINMENT_META")
    );
    assert!(
        report["warnings"]
            .as_array()
            .unwrap()
            .iter()
            .any(|w| w["code"] == "MISSING_ITINERARY")
    );

    let ToolOutcome::Completed(kickoff) = tool
        .execute(
            "call_kickoff",
            json!({
                "skill": "batch-kickoff",
                "script": "batch_context.py",
                "args": [db_path.to_str().unwrap()]
            }),
            &ctx,
        )
        .await
        .unwrap()
    else {
        panic!("expected Completed");
    };
    assert_eq!(kickoff["ok"], json!(true));
    assert!(kickoff["output_json"]["suggestedRange"]["startDate"].is_string());

    let ToolOutcome::Completed(blocked) = tool
        .execute(
            "call_bad_script",
            json!({
                "skill": "batch-kickoff",
                "script": "../../Cargo.toml"
            }),
            &ctx,
        )
        .await
        .unwrap()
    else {
        panic!("expected Completed");
    };
    assert_eq!(blocked["ok"], json!(false));
    let _ = std::fs::remove_file(&db_path);
}
