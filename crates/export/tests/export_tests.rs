#![allow(clippy::unwrap_used)]

use std::io::Cursor;

use chrono::{DateTime, NaiveDate, Utc};
use invoice_core::model::{
    EntertainmentMeta, Invoice, InvoiceCategory, InvoiceStatus, InvoiceVendorKind, RailTicketMeta,
    TaxiItineraryMeta, UserProfile,
};
use invoice_export::excel::build_summary_xlsx_bytes;
use invoice_export::html_sheets::render_printable_html;
use invoice_export::pagination::build_reimbursement_plan;
use invoice_export::zip_pack::{build_export_zip_bytes, canonical_attachment_name};
use uuid::Uuid;
use zip::ZipArchive;

fn fixed_ts() -> DateTime<Utc> {
    DateTime::parse_from_rfc3339("2026-11-30T08:00:00Z")
        .unwrap()
        .with_timezone(&Utc)
}

fn sample_profile() -> UserProfile {
    UserProfile {
        name: "张三".to_string(),
        department: "技术部".to_string(),
        title: "工程师".to_string(),
    }
}

fn make_daily_taxi(day: u32, cents: i64) -> Invoice {
    let date = NaiveDate::from_ymd_opt(2026, 11, day).unwrap();
    Invoice {
        id: Uuid::new_v4(),
        batch_id: None,
        source_ref: format!("local:daily-{day}"),
        vendor_kind: InvoiceVendorKind::Didi,
        invoice_number: Some(format!("261120000000000000{day:02}")),
        invoice_code: None,
        issue_date: Some(date),
        service_date: Some(date),
        amount_cents: cents,
        tax_cents: None,
        seller_name: "示例出行".to_string(),
        buyer_name: Some("示例科技有限公司".to_string()),
        buyer_tax_id: Some("91110000XXXXXXXXXX".to_string()),
        item_name: Some("*运输服务*客运服务费".to_string()),
        category: InvoiceCategory::Daily,
        expense_type: None,
        project_name: None,
        status: InvoiceStatus::Confirmed,
        description: "日常打车".to_string(),
        file_path: "nonexistent.pdf".to_string(),
        business_fingerprint: format!("fp-daily-{day}"),
        rail_meta: None,
        taxi_meta: Some(TaxiItineraryMeta {
            city: Some("示例常驻城市".to_string()),
            start_time: None,
            origin: "公司".to_string(),
            destination: format!("客户地点{day}"),
            itinerary_pdf_path: Some(format!("itinerary_{day}.pdf")),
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
fn daily_aggregation_groups_by_expense_type_and_paginates_half_a4() {
    // 2 笔同类交通费合并为 1 行 + 10 笔不同费用类型 = 11 行 -> 第 1 页 2 张半页单（5+5=10），第 2 页 1 张半页单（1）
    let mut batch: Vec<Invoice> = vec![make_daily_taxi(1, 1500), make_daily_taxi(2, 2500)];
    for idx in 1..=10_u32 {
        let mut inv = make_daily_taxi(idx + 2, 1000);
        inv.expense_type = Some(format!("费用科目{idx}"));
        batch.push(inv);
    }

    let plan = build_reimbursement_plan(&batch);

    assert_eq!(plan.daily_pages.len(), 2);
    assert_eq!(plan.daily_pages[0].forms.len(), 2);
    assert_eq!(plan.daily_pages[0].forms[0].items.len(), 5);
    assert_eq!(plan.daily_pages[0].forms[0].items[0].purpose, "交通费");
    assert_eq!(plan.daily_pages[0].forms[0].items[0].amount_cents, 4000);
    assert_eq!(plan.daily_pages[0].forms[0].subtotal_cents, 8000);
    assert_eq!(plan.daily_pages[1].forms.len(), 1);
    assert_eq!(plan.daily_pages[1].forms[0].items.len(), 1);
    assert_eq!(plan.daily_pages[1].forms[0].subtotal_cents, 1000);
    assert_eq!(plan.grand_total_cents, 14_000);
}

#[test]
fn travel_aggregation_groups_by_project_and_counts_attachments() {
    let d1 = NaiveDate::from_ymd_opt(2026, 11, 10).unwrap();
    let d2 = NaiveDate::from_ymd_opt(2026, 11, 12).unwrap();

    let mut rail = make_daily_taxi(10, 11_200);
    rail.vendor_kind = InvoiceVendorKind::Railway12306;
    rail.category = InvoiceCategory::Travel;
    rail.project_name = Some("示例项目甲".to_string());
    rail.taxi_meta = None;
    rail.rail_meta = Some(RailTicketMeta {
        ticket_no: None,
        train_no: "C2701".to_string(),
        from_station: "示例常驻站".to_string(),
        to_station: "示例目的地A".to_string(),
        travel_date: d1,
        seat_class: None,
    });

    let mut trip_taxi = make_daily_taxi(12, 4250);
    trip_taxi.category = InvoiceCategory::Travel;
    trip_taxi.project_name = Some("示例项目甲".to_string());
    trip_taxi.service_date = Some(d2);

    let plan = build_reimbursement_plan(&[rail, trip_taxi]);

    assert_eq!(plan.travel_rows.len(), 1);
    let row = &plan.travel_rows[0];
    assert_eq!(row.project_name, "示例项目甲");
    assert_eq!(row.destination, "示例目的地A");
    assert_eq!(row.date_range, "2026-11-10 ~ 2026-11-12");
    assert_eq!(row.train_cents, 11_200);
    assert_eq!(row.local_taxi_cents, 4250);
    assert_eq!(row.total_cents, 15_450);
    // 1 张铁路票 + 1 张网约车票含行程单（2张）= 3 张单据
    assert_eq!(row.attachment_count, 3);
}

#[test]
fn export_generates_valid_xlsx_printable_html_and_zip_archive() {
    let daily = make_daily_taxi(14, 4250);
    let mut meal = make_daily_taxi(15, 32_000);
    meal.vendor_kind = InvoiceVendorKind::GenericVat;
    meal.category = InvoiceCategory::Entertainment;
    meal.taxi_meta = None;
    meal.entertainment_meta = Some(EntertainmentMeta {
        client_name: Some("示例客户".to_string()),
        location: Some("示例餐饮酒楼".to_string()),
        purpose: Some("项目需求沟通".to_string()),
        sub_type: "meal".to_string(),
    });

    let invoices = vec![daily.clone(), meal];
    assert_eq!(
        canonical_attachment_name(0, &daily),
        "01_日常报销_20261114_42.50元.pdf"
    );

    let plan = build_reimbursement_plan(&invoices);
    let html = render_printable_html(&plan, &sample_profile(), "2026-11-30").unwrap();
    assert!(html.contains("日常费用报销单"));
    assert!(html.contains("招待费申请表"));
    assert!(html.contains("肆拾贰元伍角整"));
    assert!(html.contains("交通费发票需提供行程单"));
    assert!(html.contains("half-a4"));

    let xlsx_bytes = build_summary_xlsx_bytes(&invoices).unwrap();
    assert_eq!(&xlsx_bytes[..2], b"PK", "xlsx must be a valid OOXML zip");

    let zip_bytes = build_export_zip_bytes(&invoices, &sample_profile(), "2026-11-30").unwrap();
    let mut archive = ZipArchive::new(Cursor::new(zip_bytes)).unwrap();
    assert!(archive.by_name("报销汇总清单.xlsx").is_ok());
    assert!(archive.by_name("报销贴票单据_A4打印版.html").is_ok());
}

fn write_minimal_pdf(path: &std::path::Path) {
    use lopdf::{Dictionary, Document, Object, Stream, dictionary};
    let mut doc = Document::with_version("1.5");
    let root_pages_id = doc.new_object_id();
    let content_id = doc.add_object(Stream::new(Dictionary::new(), Vec::new()));
    let page_id = doc.add_object(dictionary! {
        "Type" => "Page",
        "Parent" => root_pages_id,
        "MediaBox" => vec![0.into(), 0.into(), 595.into(), 842.into()],
        "Contents" => content_id,
    });
    doc.objects.insert(
        root_pages_id,
        Object::Dictionary(dictionary! {
            "Type" => "Pages",
            "Kids" => vec![page_id.into()],
            "Count" => 1,
        }),
    );
    let catalog_id = doc.add_object(dictionary! {
        "Type" => "Catalog",
        "Pages" => root_pages_id,
    });
    doc.trailer.set("Root", catalog_id);
    doc.save(path).unwrap();
}

#[test]
fn merge_pdfs_pure_rust_combines_multiple_pdfs_losslessly() {
    let dir = std::env::temp_dir().join(format!("parity_pdf_merge_{}", Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    let p1 = dir.join("a.pdf");
    let p2 = dir.join("b.pdf");
    let out = dir.join("merged.pdf");
    write_minimal_pdf(&p1);
    write_minimal_pdf(&p2);

    invoice_export::pdf_impose::merge_pdfs_pure_rust(&[p1, p2], &out).unwrap();
    let merged = lopdf::Document::load(&out).unwrap();
    assert_eq!(merged.get_pages().len(), 2);

    let _ = std::fs::remove_dir_all(&dir);
}
