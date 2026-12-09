#![allow(clippy::unwrap_used)]

use chrono::{DateTime, NaiveDate, Utc};
use invoice_core::db::{Ledger, LedgerEvent};
use invoice_core::fingerprint::{format_yuan_cents, to_chinese_capital};
use invoice_core::model::{
    CompanyConfig, Invoice, InvoiceCategory, InvoiceStatus, InvoiceVendorKind, MemoryEntry,
    TaxiItineraryMeta,
};
use invoice_core::verifier::{VerificationIssueKind, verify_invoice};
use uuid::Uuid;

fn fixed_ts() -> DateTime<Utc> {
    DateTime::parse_from_rfc3339("2026-11-20T08:00:00Z")
        .unwrap()
        .with_timezone(&Utc)
}

fn company_cfg() -> CompanyConfig {
    CompanyConfig {
        buyer_name: "示例科技有限公司".to_string(),
        buyer_tax_id: "91110000XXXXXXXXXX".to_string(),
    }
}

fn sample_didi_invoice() -> Invoice {
    Invoice {
        id: Uuid::new_v4(),
        batch_id: None,
        source_ref: "mail:didi-01".to_string(),
        vendor_kind: InvoiceVendorKind::Didi,
        invoice_number: Some("26112000000055555555".to_string()),
        invoice_code: None,
        issue_date: NaiveDate::from_ymd_opt(2026, 11, 14),
        service_date: NaiveDate::from_ymd_opt(2026, 11, 14),
        amount_cents: 4250,
        tax_cents: Some(124),
        seller_name: "示例出行科技".to_string(),
        buyer_name: Some("示例科技有限公司".to_string()),
        buyer_tax_id: Some("91110000XXXXXXXXXX".to_string()),
        item_name: Some("*运输服务*客运服务费".to_string()),
        category: InvoiceCategory::Daily,
        expense_type: None,
        project_name: None,
        status: InvoiceStatus::Pending,
        description: "公司 -> 示例高铁站".to_string(),
        file_path: "didi.pdf".to_string(),
        business_fingerprint: "fp-didi-01".to_string(),
        rail_meta: None,
        taxi_meta: Some(TaxiItineraryMeta {
            city: Some("示例常驻城市".to_string()),
            start_time: None,
            origin: "公司".to_string(),
            destination: "示例高铁站".to_string(),
            itinerary_pdf_path: Some("didi_itinerary.pdf".to_string()),
        }),
        entertainment_meta: None,
        role: invoice_core::model::InvoiceRole::Normal,
        substitute_meta: None,
        extra_attachments: Vec::new(),
        approval_instance_id: None,
        created_at: fixed_ts(),
    }
}

#[test]
fn verifier_catches_arithmetic_buyer_and_missing_itinerary_violations() {
    let mut inv = sample_didi_invoice();
    inv.buyer_tax_id = Some("91000000WRONG00000".to_string());
    inv.taxi_meta.as_mut().unwrap().itinerary_pdf_path = None;

    // 4100 + 124 = 4224 != 4250
    let issues = verify_invoice(&inv, &company_cfg(), Some(4100));
    let kinds: Vec<VerificationIssueKind> = issues.iter().map(|i| i.kind).collect();

    assert!(kinds.contains(&VerificationIssueKind::ArithmeticMismatch));
    assert!(kinds.contains(&VerificationIssueKind::BuyerTaxIdMismatch));
    assert!(kinds.contains(&VerificationIssueKind::MissingTaxiItinerary));
    assert!(issues.iter().all(|i| i.blocking));
}

#[test]
fn verifier_accepts_valid_invoice_with_exact_tax_sum() {
    let inv = sample_didi_invoice();
    let issues = verify_invoice(&inv, &company_cfg(), Some(4126));
    assert!(issues.is_empty(), "expected no issues, got: {issues:?}");
}

#[test]
fn ledger_persists_invoices_events_and_cursors_idempotently() {
    let ledger = Ledger::open_in_memory().unwrap();
    let mut inv = sample_didi_invoice();
    let now = fixed_ts();

    ledger.upsert_invoice(&inv, now).unwrap();
    inv.status = InvoiceStatus::Confirmed;
    ledger.upsert_invoice(&inv, now).unwrap();

    let fetched = ledger.get_invoice(inv.id).unwrap().unwrap();
    assert_eq!(fetched.status, InvoiceStatus::Confirmed);
    assert_eq!(
        ledger
            .list_invoices(Some(InvoiceStatus::Confirmed))
            .unwrap()
            .len(),
        1
    );
    assert!(
        ledger
            .list_invoices(Some(InvoiceStatus::Pending))
            .unwrap()
            .is_empty()
    );

    let event = LedgerEvent {
        id: Uuid::new_v4(),
        entity_id: inv.id.to_string(),
        event_type: "invoice_confirmed".to_string(),
        payload_json: r#"{"by":"card_click"}"#.to_string(),
        created_at: now,
    };
    ledger.append_event(&event).unwrap();
    let events = ledger.list_events_for_entity(&inv.id.to_string()).unwrap();
    assert_eq!(events, vec![event]);

    ledger
        .set_sync_cursor("feishu_mail", "msg_100", now)
        .unwrap();
    assert_eq!(
        ledger.get_sync_cursor("feishu_mail").unwrap().as_deref(),
        Some("msg_100")
    );

    let mem = MemoryEntry {
        key: "travel.project_mapping".to_string(),
        content: "前往示例目的地A的出差归入示例项目甲".to_string(),
        updated_at: now,
    };
    ledger.upsert_memory(&mem).unwrap();
    assert_eq!(ledger.list_memories().unwrap(), vec![mem]);
}

#[test]
fn verifier_accepts_foreign_receipt_without_chinese_buyer_tax_id() {
    let mut receipt = sample_didi_invoice();
    receipt.vendor_kind = InvoiceVendorKind::ForeignReceipt;
    receipt.taxi_meta = None;
    receipt.buyer_name = Some("Personal Cardholder".to_string());
    receipt.buyer_tax_id = None;
    receipt.tax_cents = None;
    receipt.amount_cents = 35_800;
    receipt.description = "Overseas hotel receipt (USD 49.50 -> RMB 358.00)".to_string();

    let issues = verify_invoice(&receipt, &company_cfg(), None);
    assert!(
        issues.is_empty(),
        "foreign receipt should not fail Chinese tax ID checks: {issues:?}"
    );

    // 金额非法仍必须阻断
    receipt.amount_cents = 0;
    let bad = verify_invoice(&receipt, &company_cfg(), None);
    assert!(
        bad.iter()
            .any(|i| i.kind == VerificationIssueKind::NonPositiveAmount && i.blocking)
    );
}

#[test]
fn exact_yuan_and_chinese_capital_formatting_handles_financial_edges() {
    assert_eq!(format_yuan_cents(0), "0.00");
    assert_eq!(format_yuan_cents(5), "0.05");
    assert_eq!(format_yuan_cents(132_750), "1327.50");
    assert_eq!(format_yuan_cents(-4250), "-42.50");

    assert_eq!(to_chinese_capital(0).unwrap(), "零元整");
    assert_eq!(
        to_chinese_capital(132_750).unwrap(),
        "壹仟叁佰贰拾柒元伍角整"
    );
    assert_eq!(to_chinese_capital(10_005).unwrap(), "壹佰元零伍分");
    assert_eq!(to_chinese_capital(1_000_000).unwrap(), "壹万元整");
    assert!(to_chinese_capital(-1).is_err());
}

#[test]
fn ledger_isolates_batch_invoices_while_sharing_submitted_reimbursements() {
    let ledger = Ledger::open_in_memory().unwrap();
    let now = Utc::now();

    let mut a_pending = sample_didi_invoice();
    a_pending.batch_id = Some("batch_a".to_string());
    a_pending.status = InvoiceStatus::Pending;

    let mut a_submitted = sample_didi_invoice();
    a_submitted.batch_id = Some("batch_a".to_string());
    a_submitted.status = InvoiceStatus::Submitted;
    a_submitted.invoice_number = Some("26112000000066666666".to_string());

    let mut b_pending = sample_didi_invoice();
    b_pending.batch_id = Some("batch_b".to_string());
    b_pending.status = InvoiceStatus::Pending;
    b_pending.invoice_number = Some("26112000000077777777".to_string());

    ledger.upsert_invoice(&a_pending, now).unwrap();
    ledger.upsert_invoice(&a_submitted, now).unwrap();
    ledger.upsert_invoice(&b_pending, now).unwrap();

    let batch_a = ledger.list_invoices_by_batch("batch_a", None).unwrap();
    assert_eq!(batch_a.len(), 2);
    assert!(batch_a.iter().any(|i| i.id == a_pending.id));
    assert!(batch_a.iter().any(|i| i.id == a_submitted.id));

    let batch_b = ledger.list_invoices_by_batch("batch_b", None).unwrap();
    assert_eq!(batch_b.len(), 1);
    assert_eq!(batch_b[0].id, b_pending.id);

    let shared_reimbursed = ledger
        .list_invoices(Some(InvoiceStatus::Submitted))
        .unwrap();
    assert_eq!(shared_reimbursed.len(), 1);
    assert_eq!(shared_reimbursed[0].id, a_submitted.id);

    // 删除 batch_a：清除未报销草稿，保留已报销票据在共享台账中
    let rec = invoice_core::db::WorkbenchSessionRecord {
        thread_id: "batch_a".to_string(),
        title: "测试批次 A".to_string(),
        status: "active".to_string(),
        agent_session_json: "{}".to_string(),
        timeline_json: "[]".to_string(),
        created_at: now,
        updated_at: now,
    };
    ledger.upsert_workbench_session(&rec).unwrap();
    assert!(ledger.delete_workbench_session("batch_a").unwrap());
    assert!(ledger.get_workbench_session("batch_a").unwrap().is_none());
    assert!(ledger.get_invoice(a_pending.id).unwrap().is_none());
    assert!(ledger.get_invoice(a_submitted.id).unwrap().is_some());
    assert_eq!(
        ledger
            .list_invoices(Some(InvoiceStatus::Submitted))
            .unwrap()
            .len(),
        1
    );
}

#[test]
fn fx_integer_conversion_and_sqlite_cache_are_exact() {
    use invoice_core::fx::{
        FxRateQuote, convert_to_cny_cents, format_fx_audit_note, format_rate_micros,
        normalize_currency, parse_decimal_scaled,
    };

    assert_eq!(normalize_currency("us$").unwrap(), "USD");
    assert_eq!(normalize_currency("日元").unwrap(), "JPY");
    assert_eq!(normalize_currency("rmb").unwrap(), "CNY");

    let rate_micros = parse_decimal_scaled("7.245", 6).unwrap();
    assert_eq!(rate_micros, 7_245_000);
    assert_eq!(format_rate_micros(rate_micros), "7.2450");

    let foreign_cents = parse_decimal_scaled("49.50", 2).unwrap();
    let cny_cents = convert_to_cny_cents(foreign_cents, rate_micros).unwrap();
    // 49.50 * 7.245 = 358.6275 -> 四舍五入为 358.63 元 (35863 分)
    assert_eq!(cny_cents, 35_863);
    assert_eq!(
        format_fx_audit_note("USD", foreign_cents, rate_micros, "2026-11-14", cny_cents),
        "USD 49.50 × 7.2450（2026-11-14）= ¥358.63"
    );

    let ledger = Ledger::open_in_memory().unwrap();
    let quote = FxRateQuote {
        currency: "USD".to_string(),
        rate_date: "2026-11-14".to_string(),
        rate_micros,
        rate_display: "7.2450".to_string(),
        source: "ECB / Frankfurter".to_string(),
        fetched_at: Utc::now(),
    };
    ledger.upsert_fx_rate(&quote).unwrap();
    let cached = ledger.get_fx_rate("USD", "2026-11-14").unwrap().unwrap();
    assert_eq!(cached.rate_micros, 7_245_000);
    assert_eq!(cached.source, "ECB / Frankfurter");
}
