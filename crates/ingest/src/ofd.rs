use std::io::{Cursor, Read};

use chrono::{DateTime, NaiveDate, Utc};
use invoice_core::fingerprint::compute_business_fingerprint;
use invoice_core::model::{
    Invoice, InvoiceCategory, InvoiceStatus, InvoiceVendorKind, RailTicketMeta,
};
use quick_xml::Reader;
use quick_xml::events::Event;
use uuid::Uuid;
use zip::ZipArchive;

use crate::error::IngestError;

/// L1 确定性解析结果（附带不含税金额，供 `Verifier` 做价税勾稽校验）
#[derive(Debug, Clone)]
pub struct ParsedInvoice {
    pub invoice: Invoice,
    pub net_amount_cents: Option<i64>,
}

#[derive(Debug, Default)]
struct RawOfdFields {
    invoice_number: Option<String>,
    invoice_code: Option<String>,
    issue_date: Option<String>,
    total_amount: Option<String>,
    net_amount: Option<String>,
    tax_amount: Option<String>,
    seller_name: Option<String>,
    buyer_name: Option<String>,
    buyer_tax_id: Option<String>,
    item_name: Option<String>,
    ticket_no: Option<String>,
    train_no: Option<String>,
    from_station: Option<String>,
    to_station: Option<String>,
    travel_date: Option<String>,
    seat_class: Option<String>,
}

/// 纯整数字符串金额解析（如 `"56.00"` -> `5600`，绝不使用浮点运算）
pub fn parse_yuan_to_cents(raw: &str) -> Result<i64, IngestError> {
    let cleaned = raw.trim().trim_start_matches(['¥', '￥']).replace(',', "");
    if cleaned.is_empty() {
        return Err(IngestError::ParseFailed("empty amount string".to_string()));
    }
    let (neg, unsigned) = cleaned
        .strip_prefix('-')
        .map_or((false, cleaned.as_str()), |s| (true, s));
    let mut parts = unsigned.split('.');
    let yuan_part = parts.next().unwrap_or("0");
    let frac_part = parts.next().unwrap_or("");
    if parts.next().is_some() {
        return Err(IngestError::ParseFailed(format!("invalid amount: {raw}")));
    }

    let yuan: i64 = yuan_part
        .parse()
        .map_err(|_| IngestError::ParseFailed(format!("invalid yuan part: {raw}")))?;
    let mut frac_digits = frac_part.chars().take(2).collect::<String>();
    while frac_digits.len() < 2 {
        frac_digits.push('0');
    }
    let cents: i64 = frac_digits
        .parse()
        .map_err(|_| IngestError::ParseFailed(format!("invalid cents part: {raw}")))?;

    let total = yuan * 100 + cents;
    Ok(if neg { -total } else { total })
}

fn parse_flexible_date(raw: &str) -> Option<NaiveDate> {
    let s = raw.trim();
    for fmt in ["%Y-%m-%d", "%Y/%m/%d", "%Y%m%d", "%Y年%m月%d日"] {
        if let Ok(d) = NaiveDate::parse_from_str(s, fmt) {
            return Some(d);
        }
    }
    if s.len() >= 10 {
        return NaiveDate::parse_from_str(&s[..10], "%Y-%m-%d").ok();
    }
    None
}

fn assign_tag(fields: &mut RawOfdFields, tag: &str, val: String) {
    if val.is_empty() {
        return;
    }
    match tag {
        "InvoiceNo" | "Fphm" | "EInvoiceNo" | "ElectronicInvoiceRailwayETicketNumber" => {
            fields.invoice_number = Some(val);
        }
        "InvoiceCode" | "Fpdm" => fields.invoice_code = Some(val),
        "IssueTime" | "IssueDate" | "Kprq" | "DateOfIssue" => fields.issue_date = Some(val),
        "TaxInclusiveTotalAmount" | "TotalTaxIncludedAmount" | "Jshj" | "Fare" => {
            fields.total_amount = Some(val);
        }
        "TaxExclusiveTotalAmount" | "Hjje" | "TotalAmountExcludingTax" => {
            fields.net_amount = Some(val);
        }
        "TaxTotalAmount" | "Hjse" | "TaxAmount" => fields.tax_amount = Some(val),
        "SellerName" | "Xsfmc" => fields.seller_name = Some(val),
        "BuyerName" | "Gmfmc" | "NameOfPurchaser" => fields.buyer_name = Some(val),
        "BuyerTaxID" | "Gmfnsrsbh" | "UnifiedSocialCreditCodeOfPurchaser" => {
            fields.buyer_tax_id = Some(val);
        }
        "ItemName" | "Xmmc" => fields.item_name = Some(val),
        "TicketNo" | "DzKph" | "ElectronicTicketNo" | "ETicketNumber" => {
            fields.ticket_no = Some(val);
        }
        "TrainNo" | "Cc" | "TrainNumber" => fields.train_no = Some(val),
        "FromStation" | "Cfz" | "DepartureStation" => fields.from_station = Some(val),
        "ToStation" | "Ddz" | "ArrivalStation" | "DestinationStation" => {
            fields.to_station = Some(val);
        }
        "TravelDate" | "Ccrq" | "DepartureDate" => fields.travel_date = Some(val),
        "SeatClass" | "Xb" | "SeatLevel" => fields.seat_class = Some(val),
        _ => {}
    }
}

fn extract_fields_from_xml(xml: &str, fields: &mut RawOfdFields) -> Result<(), IngestError> {
    let mut reader = Reader::from_str(xml);
    let mut current_tag = String::new();
    let mut buf = Vec::new();

    loop {
        match reader.read_event_into(&mut buf)? {
            Event::Start(e) => {
                let raw = String::from_utf8_lossy(e.local_name().as_ref()).into_owned();
                current_tag = raw;
            }
            Event::Text(e) if !current_tag.is_empty() => {
                let text = e.unescape()?.trim().to_string();
                assign_tag(fields, &current_tag, text);
            }
            Event::End(_) => current_tag.clear(),
            Event::Eof => break,
            _ => {}
        }
        buf.clear();
    }
    Ok(())
}

fn build_invoice_from_fields(
    fields: RawOfdFields,
    source_ref: String,
    file_path: String,
    now: DateTime<Utc>,
) -> Result<ParsedInvoice, IngestError> {
    let amount_str = fields
        .total_amount
        .as_deref()
        .ok_or_else(|| IngestError::ParseFailed("missing total amount in OFD XML".to_string()))?;
    let amount_cents = parse_yuan_to_cents(amount_str)?;
    let tax_cents = fields
        .tax_amount
        .as_deref()
        .map(parse_yuan_to_cents)
        .transpose()?;
    let net_amount_cents = fields
        .net_amount
        .as_deref()
        .map(parse_yuan_to_cents)
        .transpose()?;

    let issue_date = fields.issue_date.as_deref().and_then(parse_flexible_date);
    let travel_date = fields.travel_date.as_deref().and_then(parse_flexible_date);

    let rail_meta = match (&fields.train_no, &fields.from_station, &fields.to_station) {
        (Some(train), Some(from), Some(to)) => Some(RailTicketMeta {
            ticket_no: fields.ticket_no.clone(),
            train_no: train.clone(),
            from_station: from.clone(),
            to_station: to.clone(),
            travel_date: travel_date.or(issue_date).unwrap_or_default(),
            seat_class: fields.seat_class.clone(),
        }),
        _ => None,
    };

    let vendor_kind = if rail_meta.is_some() {
        InvoiceVendorKind::Railway12306
    } else {
        InvoiceVendorKind::GenericVat
    };
    let description = rail_meta.as_ref().map_or_else(
        || fields.item_name.clone().unwrap_or_default(),
        |r| format!("{} {} → {}", r.train_no, r.from_station, r.to_station),
    );

    let mut invoice = Invoice {
        id: Uuid::new_v4(),
        batch_id: None,
        source_ref,
        vendor_kind,
        invoice_number: fields.invoice_number,
        invoice_code: fields.invoice_code,
        issue_date,
        service_date: travel_date.or(issue_date),
        amount_cents,
        tax_cents,
        seller_name: fields
            .seller_name
            .unwrap_or_else(|| "中国国家铁路集团有限公司".to_string()),
        buyer_name: fields.buyer_name,
        buyer_tax_id: fields.buyer_tax_id,
        item_name: fields.item_name,
        category: InvoiceCategory::NeedsReview,
        expense_type: None,
        project_name: None,
        status: InvoiceStatus::Pending,
        description,
        file_path,
        business_fingerprint: String::new(),
        rail_meta,
        taxi_meta: None,
        entertainment_meta: None,
        role: invoice_core::model::InvoiceRole::Normal,
        substitute_meta: None,
        extra_attachments: Vec::new(),
        approval_instance_id: None,
        created_at: now,
    };
    invoice.business_fingerprint = compute_business_fingerprint(&invoice);

    Ok(ParsedInvoice {
        invoice,
        net_amount_cents,
    })
}

/// 解析 OFD（ZIP 内嵌标准税务/12306 XML）为确定性 `Invoice` 领域对象
pub fn parse_ofd_bytes(
    ofd_bytes: &[u8],
    source_ref: impl Into<String>,
    file_path: impl Into<String>,
    now: DateTime<Utc>,
) -> Result<ParsedInvoice, IngestError> {
    let mut archive = ZipArchive::new(Cursor::new(ofd_bytes))?;
    let mut fields = RawOfdFields::default();

    for idx in 0..archive.len() {
        let mut entry = archive.by_index(idx)?;
        if !entry.name().to_ascii_lowercase().ends_with(".xml") {
            continue;
        }
        let mut content = String::new();
        if entry.read_to_string(&mut content).is_ok() {
            extract_fields_from_xml(&content, &mut fields)?;
        }
    }

    build_invoice_from_fields(fields, source_ref.into(), file_path.into(), now)
}
