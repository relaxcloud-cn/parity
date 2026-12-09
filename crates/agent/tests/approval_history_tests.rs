use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use chrono::{NaiveDate, Utc};
use invoice_agent::tool::{ToolCall, ToolContext, ToolOutcome, ToolRegistry};
use invoice_agent::tools::approval_history_tools::{
    ApprovalHistoryQueryTool, ApprovalHistorySyncTool,
};
use invoice_agent::tools::ledger_tools::DedupCheckTool;
use invoice_core::db::Ledger;
use invoice_core::model::{
    ApprovalProvider, HistoricalApproval, Invoice, InvoiceCategory, InvoiceStatus,
    InvoiceVendorKind,
};
use serde_json::json;
use uuid::Uuid;

#[derive(Debug)]
struct FakeApprovalProvider {
    history: Vec<HistoricalApproval>,
}

#[async_trait]
impl ApprovalProvider for FakeApprovalProvider {
    fn name(&self) -> &'static str {
        "fake_feishu"
    }

    async fn fetch_historical_approvals(&self) -> anyhow::Result<Vec<HistoricalApproval>> {
        Ok(self.history.clone())
    }

    async fn submit_invoice_approval(
        &self,
        invoice: &Invoice,
        _dry_run: bool,
    ) -> anyhow::Result<String> {
        Ok(format!("INST_{}", invoice.id))
    }
}

fn sample_duplicate_invoice() -> Invoice {
    Invoice {
        id: Uuid::new_v4(),
        batch_id: None,
        source_ref: "local".to_string(),
        vendor_kind: InvoiceVendorKind::Railway12306,
        invoice_number: Some("26119121164000191104".to_string()),
        invoice_code: None,
        issue_date: NaiveDate::from_ymd_opt(2026, 11, 6),
        service_date: NaiveDate::from_ymd_opt(2026, 10, 29),
        amount_cents: 5400,
        tax_cents: Some(446),
        seller_name: "铁路".to_string(),
        buyer_name: None,
        buyer_tax_id: None,
        item_name: None,
        category: InvoiceCategory::Travel,
        expense_type: None,
        project_name: None,
        status: InvoiceStatus::Pending,
        description: "G3936".to_string(),
        file_path: "ticket.ofd".to_string(),
        business_fingerprint: "fp_test".to_string(),
        rail_meta: None,
        taxi_meta: None,
        entertainment_meta: None,
        role: invoice_core::model::InvoiceRole::Normal,
        substitute_meta: None,
        extra_attachments: Vec::new(),
        approval_instance_id: None,
        created_at: Utc::now(),
    }
}

fn sample_history() -> Vec<HistoricalApproval> {
    vec![
        HistoricalApproval {
            instance_id: "inst_001".to_string(),
            provider: "feishu".to_string(),
            title: "10月差旅费报销-示例项目A".to_string(),
            status: "APPROVED".to_string(),
            submitted_at: Utc::now(),
            amount_cents: 5400,
            invoice_number: Some("26119121164000191104".to_string()),
            business_fingerprint: None,
            summary: "高铁二等座 雄安->北京西".to_string(),
        },
        HistoricalApproval {
            instance_id: "inst_002".to_string(),
            provider: "feishu".to_string(),
            title: "日常办公交通费".to_string(),
            status: "REJECTED".to_string(),
            submitted_at: Utc::now(),
            amount_cents: 8800,
            invoice_number: Some("9999999999".to_string()),
            business_fingerprint: None,
            summary: "已驳回单据不应拦截".to_string(),
        },
    ]
}

#[tokio::test]
async fn optional_approval_sync_populates_local_kb_and_powers_offline_dedup() {
    let ledger = Arc::new(Mutex::new(Ledger::open_in_memory().expect("in-memory db")));
    let provider = Arc::new(FakeApprovalProvider {
        history: sample_history(),
    });

    let mut registry = ToolRegistry::new();
    registry.register(Arc::new(ApprovalHistorySyncTool::new(
        Arc::clone(&ledger),
        provider,
    )));
    registry.register(Arc::new(ApprovalHistoryQueryTool::new(Arc::clone(&ledger))));
    registry.register(Arc::new(DedupCheckTool::new(Arc::clone(&ledger))));

    let ctx = ToolContext::new();

    // 1. 可选冷启动同步：落盘到 SQLite historical_approvals 并记录增量游标
    let sync_out = registry
        .dispatch(
            &ToolCall {
                id: "c_sync".to_string(),
                name: "approval_history_sync".to_string(),
                arguments: json!({}),
            },
            &ctx,
        )
        .await
        .expect("sync ok");
    let ToolOutcome::Completed(sync_val) = sync_out else {
        panic!("expected completed");
    };
    assert_eq!(sync_val["synced_count"], 2);
    assert_eq!(sync_val["approved_count"], 1);

    let cursor = ledger
        .lock()
        .expect("lock")
        .get_sync_cursor("approval_history:fake_feishu")
        .expect("cursor");
    assert!(cursor.is_some());

    // 2. 本地基建查询（离线可用，支持状态 + 关键词过滤）
    let query_out = registry
        .dispatch(
            &ToolCall {
                id: "c_query".to_string(),
                name: "approval_history_query".to_string(),
                arguments: json!({ "status": "APPROVED", "query": "雄安" }),
            },
            &ctx,
        )
        .await
        .expect("query ok");
    let ToolOutcome::Completed(query_val) = query_out else {
        panic!("expected completed");
    };
    assert_eq!(query_val["count"], 1);
    assert_eq!(query_val["approvals"][0]["instance_id"], "inst_001");

    // 3. 写入一张同发票号候选票（即使初始为 Confirmed），验证 dedup_check 自动降级为 DuplicateSuspected
    let mut dup_inv = sample_duplicate_invoice();
    dup_inv.status = InvoiceStatus::Confirmed;
    ledger
        .lock()
        .expect("lock")
        .upsert_invoice(&dup_inv, Utc::now())
        .expect("upsert");

    let dedup_out = registry
        .dispatch(
            &ToolCall {
                id: "c_dedup".to_string(),
                name: "dedup_check".to_string(),
                arguments: json!({}),
            },
            &ctx,
        )
        .await
        .expect("dedup ok");
    let ToolOutcome::Completed(dedup_val) = dedup_out else {
        panic!("expected completed");
    };
    assert_eq!(dedup_val["match_count"], 1);
    assert_eq!(dedup_val["downgraded_count"], 1);
    let stored = ledger
        .lock()
        .expect("lock")
        .get_invoice(dup_inv.id)
        .expect("get")
        .expect("exists");
    assert_eq!(stored.status, InvoiceStatus::DuplicateSuspected);
}
