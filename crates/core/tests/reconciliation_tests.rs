#![allow(clippy::unwrap_used)]

use chrono::{DateTime, NaiveDate, Utc};
use invoice_core::dedup::reconcile_invoices;
use invoice_core::fingerprint::compute_business_fingerprint;
use invoice_core::model::{
    DedupSeverity, HistoricalApproval, Invoice, InvoiceCategory, InvoiceStatus, InvoiceVendorKind,
    RailTicketMeta,
};
use uuid::Uuid;

fn fixed_ts() -> DateTime<Utc> {
    DateTime::parse_from_rfc3339("2026-11-20T08:00:00Z")
        .unwrap()
        .with_timezone(&Utc)
}

fn make_rail_invoice(
    invoice_number: Option<&str>,
    issue_date: NaiveDate,
    travel_date: NaiveDate,
    train_no: &str,
    amount_cents: i64,
) -> Invoice {
    let mut inv = Invoice {
        id: Uuid::new_v4(),
        batch_id: None,
        source_ref: "mail:sample-msg".to_string(),
        vendor_kind: InvoiceVendorKind::Railway12306,
        invoice_number: invoice_number.map(ToString::to_string),
        invoice_code: None,
        issue_date: Some(issue_date),
        service_date: Some(travel_date),
        amount_cents,
        tax_cents: Some(462),
        seller_name: "示例铁路局".to_string(),
        buyer_name: Some("示例科技有限公司".to_string()),
        buyer_tax_id: Some("91110000XXXXXXXXXX".to_string()),
        item_name: Some("*运输服务*铁路客票".to_string()),
        category: InvoiceCategory::Travel,
        expense_type: None,
        project_name: Some("示例项目甲".to_string()),
        status: InvoiceStatus::Pending,
        description: format!("{train_no} 示例常驻站 -> 示例目的地A"),
        file_path: "sample.ofd".to_string(),
        business_fingerprint: String::new(),
        rail_meta: Some(RailTicketMeta {
            ticket_no: Some("E123456789".to_string()),
            train_no: train_no.to_string(),
            from_station: "示例常驻站".to_string(),
            to_station: "示例目的地A".to_string(),
            travel_date,
            seat_class: Some("二等座".to_string()),
        }),
        taxi_meta: None,
        entertainment_meta: None,
        role: invoice_core::model::InvoiceRole::Normal,
        substitute_meta: None,
        extra_attachments: Vec::new(),
        approval_instance_id: None,
        created_at: fixed_ts(),
    };
    inv.business_fingerprint = compute_business_fingerprint(&inv);
    inv
}

fn make_history(
    instance_id: &str,
    status: &str,
    invoice_number: Option<&str>,
    fingerprint: Option<String>,
) -> HistoricalApproval {
    HistoricalApproval {
        instance_id: instance_id.to_string(),
        provider: "feishu".to_string(),
        title: "差旅费报销".to_string(),
        status: status.to_string(),
        submitted_at: fixed_ts(),
        amount_cents: 5600,
        invoice_number: invoice_number.map(ToString::to_string),
        business_fingerprint: fingerprint,
        summary: "10月出差铁路客票".to_string(),
    }
}

#[test]
fn dedup_reissued_rail_ticket_hits_business_fingerprint_despite_later_issue_date() {
    // Arrange: 10 月乘车，11 月才补开发票且换了新的 20 位全电发票号
    let travel_date = NaiveDate::from_ymd_opt(2026, 10, 12).unwrap();
    let issue_date = NaiveDate::from_ymd_opt(2026, 11, 18).unwrap();
    let reissued = make_rail_invoice(
        Some("26112000000099999999"),
        issue_date,
        travel_date,
        "G1234",
        5600,
    );
    let approved_history = make_history(
        "APPR-202610-001",
        "APPROVED",
        Some("OLD-PAPER-TICKET-NO"),
        Some(reissued.business_fingerprint.clone()),
    );

    // Act
    let matches = reconcile_invoices(std::slice::from_ref(&reissued), &[approved_history]);

    // Assert
    assert_eq!(matches.len(), 1);
    assert_eq!(matches[0].invoice_id, reissued.id);
    assert_eq!(matches[0].severity, DedupSeverity::BusinessFingerprint);
    assert_eq!(
        matches[0].matched_approval_id.as_deref(),
        Some("APPR-202610-001")
    );
}

#[test]
fn dedup_exact_invoice_number_hits_exact_key_against_pending_approval() {
    let d = NaiveDate::from_ymd_opt(2026, 11, 5).unwrap();
    let inv = make_rail_invoice(Some("26112000000012345678"), d, d, "G888", 5600);
    let pending = make_history(
        "APPR-202611-009",
        "PENDING",
        Some("26112000000012345678"),
        None,
    );

    let matches = reconcile_invoices(&[inv], &[pending]);

    assert_eq!(matches.len(), 1);
    assert_eq!(matches[0].severity, DedupSeverity::ExactKey);
}

#[test]
fn dedup_rejected_and_canceled_approvals_do_not_block_resubmission() {
    let d = NaiveDate::from_ymd_opt(2026, 11, 6).unwrap();
    let inv = make_rail_invoice(Some("26112000000077777777"), d, d, "G555", 5600);
    let rejected = make_history(
        "APPR-REJ",
        "REJECTED",
        Some("26112000000077777777"),
        Some(inv.business_fingerprint.clone()),
    );
    let canceled = make_history(
        "APPR-CAN",
        "CANCELED",
        Some("26112000000077777777"),
        Some(inv.business_fingerprint.clone()),
    );

    let matches = reconcile_invoices(&[inv], &[rejected, canceled]);

    assert!(
        matches.is_empty(),
        "rejected/canceled history must not block"
    );
}

#[test]
fn dedup_detects_duplicate_within_same_batch() {
    let d = NaiveDate::from_ymd_opt(2026, 11, 8).unwrap();
    let first = make_rail_invoice(Some("26112000000088888888"), d, d, "G666", 5600);
    let second = make_rail_invoice(Some("26112000000088888888"), d, d, "G666", 5600);

    let matches = reconcile_invoices(&[first.clone(), second.clone()], &[]);

    assert_eq!(matches.len(), 1);
    assert_eq!(matches[0].invoice_id, second.id);
    assert_eq!(matches[0].matched_invoice_id, Some(first.id));
}
