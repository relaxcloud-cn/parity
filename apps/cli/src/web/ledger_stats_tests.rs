use std::sync::{Arc, Mutex};

use chrono::{NaiveDate, TimeZone, Utc};
use invoice_core::db::Ledger;
use invoice_core::model::{
    HistoricalApproval, Invoice, InvoiceCategory, InvoiceRole, InvoiceStatus, InvoiceVendorKind,
};
use uuid::Uuid;

use super::{LedgerStatsQuery, compute_ledger_stats};

struct TestInv<'a> {
    batch_id: &'a str,
    seller: &'a str,
    amount_cents: i64,
    category: InvoiceCategory,
    status: InvoiceStatus,
    role: InvoiceRole,
    service_ymd: (i32, u32, u32),
    created_ymd: (i32, u32, u32),
    project: Option<&'a str>,
}

fn build_invoice(spec: &TestInv<'_>) -> Invoice {
    let service_date =
        NaiveDate::from_ymd_opt(spec.service_ymd.0, spec.service_ymd.1, spec.service_ymd.2);
    let created_at = Utc
        .with_ymd_and_hms(
            spec.created_ymd.0,
            spec.created_ymd.1,
            spec.created_ymd.2,
            10,
            0,
            0,
        )
        .single()
        .expect("valid test timestamp");
    Invoice {
        id: Uuid::new_v4(),
        batch_id: Some(spec.batch_id.to_string()),
        role: spec.role,
        source_ref: format!("local_file:{}", Uuid::new_v4()),
        vendor_kind: InvoiceVendorKind::GenericVat,
        invoice_number: Some(format!("INV{}", Uuid::new_v4().simple())),
        invoice_code: None,
        issue_date: service_date,
        service_date,
        amount_cents: spec.amount_cents,
        tax_cents: None,
        seller_name: spec.seller.to_string(),
        buyer_name: None,
        buyer_tax_id: None,
        item_name: None,
        category: spec.category,
        expense_type: None,
        project_name: spec.project.map(ToString::to_string),
        status: spec.status,
        description: "测试消费".to_string(),
        file_path: String::new(),
        business_fingerprint: format!("fp:{}", Uuid::new_v4()),
        rail_meta: None,
        taxi_meta: None,
        entertainment_meta: None,
        substitute_meta: None,
        extra_attachments: Vec::new(),
        approval_instance_id: None,
        created_at,
    }
}

fn sample_specs() -> [TestInv<'static>; 6] {
    [
        TestInv {
            batch_id: "batch-11",
            seller: "网约车平台A",
            amount_cents: 10_000,
            category: InvoiceCategory::Daily,
            status: InvoiceStatus::Submitted,
            role: InvoiceRole::Normal,
            service_ymd: (2026, 11, 10),
            created_ymd: (2026, 11, 20),
            project: Some("项目Alpha"),
        },
        TestInv {
            batch_id: "batch-12",
            seller: "铁路客运A",
            amount_cents: 15_000,
            category: InvoiceCategory::Travel,
            status: InvoiceStatus::Submitted,
            role: InvoiceRole::Normal,
            service_ymd: (2026, 12, 5),
            created_ymd: (2026, 12, 6),
            project: Some("项目Beta"),
        },
        TestInv {
            batch_id: "batch-open",
            seller: "酒店集团A",
            amount_cents: 8_000,
            category: InvoiceCategory::Travel,
            status: InvoiceStatus::Confirmed,
            role: InvoiceRole::Normal,
            service_ymd: (2026, 12, 5),
            created_ymd: (2026, 12, 6),
            project: Some("项目Beta"),
        },
        TestInv {
            batch_id: "batch-open",
            seller: "网约车平台A",
            amount_cents: 4_000,
            category: InvoiceCategory::Daily,
            status: InvoiceStatus::Pending,
            role: InvoiceRole::Normal,
            service_ymd: (2026, 12, 5),
            created_ymd: (2026, 12, 6),
            project: None,
        },
        TestInv {
            batch_id: "batch-open",
            seller: "无票支出A",
            amount_cents: 9_900,
            category: InvoiceCategory::Daily,
            status: InvoiceStatus::Confirmed,
            role: InvoiceRole::UninvoicedExpense,
            service_ymd: (2026, 12, 5),
            created_ymd: (2026, 12, 6),
            project: None,
        },
        TestInv {
            batch_id: "batch-open",
            seller: "重复票A",
            amount_cents: 7_700,
            category: InvoiceCategory::Daily,
            status: InvoiceStatus::DuplicateSuspected,
            role: InvoiceRole::Normal,
            service_ymd: (2026, 12, 5),
            created_ymd: (2026, 12, 6),
            project: None,
        },
    ]
}

fn seed_sample_ledger() -> Arc<Mutex<Ledger>> {
    let ledger = Ledger::open_in_memory().expect("in-memory ledger");
    let now = Utc::now();
    for spec in &sample_specs() {
        ledger
            .upsert_invoice(&build_invoice(spec), now)
            .expect("upsert");
    }
    ledger
        .upsert_historical_approval(&HistoricalApproval {
            instance_id: "hist-pending-1".to_string(),
            provider: "feishu".to_string(),
            title: "外部审批单A".to_string(),
            status: "PENDING".to_string(),
            submitted_at: Utc
                .with_ymd_and_hms(2026, 12, 4, 9, 0, 0)
                .single()
                .expect("ts"),
            amount_cents: 5_000,
            invoice_number: None,
            business_fingerprint: None,
            summary: "审批中差旅".to_string(),
        })
        .expect("upsert hist");

    Arc::new(Mutex::new(ledger))
}

#[test]
fn computes_this_month_mom_and_advance_exposure() {
    let ledger = seed_sample_ledger();
    let today = NaiveDate::from_ymd_opt(2026, 12, 15).expect("date");
    let stats = compute_ledger_stats(
        &ledger,
        &LedgerStatsQuery {
            period: Some("this_month".to_string()),
            date_basis: Some("service".to_string()),
            month: None,
        },
        today,
    );

    assert_eq!(stats.summary.approved_cents, 15_000);
    assert_eq!(stats.summary.approved_count, 1);
    assert_eq!(stats.summary.in_flight_cents, 5_000);
    assert_eq!(stats.summary.in_flight_count, 1);
    assert_eq!(stats.summary.mom_delta_yuan.as_deref(), Some("+50.00"));
    assert_eq!(stats.summary.mom_delta_pct_label.as_deref(), Some("+50.0%"));
    assert_eq!(stats.summary.mom_positive, Some(true));

    assert_eq!(stats.advance.total_cents, 12_000);
    assert_eq!(stats.advance.confirmed_cents, 8_000);
    assert_eq!(stats.advance.pending_cents, 4_000);
    assert_eq!(stats.advance.total_count, 2);
    assert_eq!(stats.advance.batch_count, 1);
}

#[test]
fn computes_all_period_trend_and_breakdowns() {
    let ledger = seed_sample_ledger();
    let today = NaiveDate::from_ymd_opt(2026, 12, 15).expect("date");
    let stats = compute_ledger_stats(&ledger, &LedgerStatsQuery::default(), today);

    assert_eq!(stats.summary.approved_cents, 25_000);
    assert_eq!(stats.summary.approved_count, 2);
    assert_eq!(stats.summary.avg_amount_yuan, "125.00");
    assert_eq!(stats.summary.max_amount_yuan, "150.00");
    assert!(stats.summary.mom_delta_yuan.is_none());

    assert_eq!(stats.monthly_trend.len(), 2);
    assert_eq!(stats.monthly_trend[0].month, "2026-11");
    assert_eq!(stats.monthly_trend[0].approved_cents, 10_000);
    assert_eq!(stats.monthly_trend[1].month, "2026-12");
    assert_eq!(stats.monthly_trend[1].approved_cents, 15_000);
    assert_eq!(stats.monthly_trend[1].in_flight_cents, 5_000);

    assert_eq!(stats.category_breakdown.len(), 2);
    assert_eq!(stats.top_projects.len(), 2);
    assert_eq!(stats.top_projects[0].name, "项目Beta");
    assert_eq!(stats.top_vendors[0].name, "铁路客运A");
}

#[test]
fn unsettled_batch_submitted_invoices_count_as_in_flight_until_settled() {
    let ledger = Ledger::open_in_memory().expect("in-memory ledger");
    let now = Utc::now();
    ledger
        .upsert_workbench_session(&invoice_core::db::WorkbenchSessionRecord {
            thread_id: "batch-unsettled".to_string(),
            title: "2026年12月报销".to_string(),
            status: "completed".to_string(),
            agent_session_json: "{}".to_string(),
            timeline_json: "[]".to_string(),
            created_at: now,
            updated_at: now,
        })
        .expect("upsert session");
    ledger
        .upsert_invoice(
            &build_invoice(&TestInv {
                batch_id: "batch-unsettled",
                seller: "科技公司A",
                amount_cents: 98_802,
                category: InvoiceCategory::Daily,
                status: InvoiceStatus::Submitted,
                role: InvoiceRole::Normal,
                service_ymd: (2026, 12, 5),
                created_ymd: (2026, 12, 7),
                project: None,
            }),
            now,
        )
        .expect("upsert invoice");

    let shared = Arc::new(Mutex::new(ledger));
    let today = NaiveDate::from_ymd_opt(2026, 12, 7).expect("date");
    let before = compute_ledger_stats(&shared, &LedgerStatsQuery::default(), today);
    assert_eq!(before.summary.approved_cents, 0);
    assert_eq!(before.summary.in_flight_cents, 98_802);
    assert_eq!(before.summary.in_flight_count, 1);

    shared
        .lock()
        .expect("lock")
        .set_workbench_session_settled("batch-unsettled", true, now)
        .expect("settle");
    let after = compute_ledger_stats(&shared, &LedgerStatsQuery::default(), today);
    assert_eq!(after.summary.approved_cents, 98_802);
    assert_eq!(after.summary.in_flight_cents, 0);
    assert_eq!(after.summary.in_flight_count, 0);
}
