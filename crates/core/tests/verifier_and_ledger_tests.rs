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
