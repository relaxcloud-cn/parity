use std::collections::BTreeMap;

use chrono::NaiveDate;
use invoice_core::model::{Invoice, InvoiceCategory, InvoiceRole, InvoiceVendorKind};
use serde::{Deserialize, Serialize};

/// 严格对应《报销贴票单据模板.xls》的硬性排版容量
pub const DAILY_ROWS_PER_FORM: usize = 4;
pub const DAILY_FORMS_PER_PAGE: usize = 3;
pub const TRAVEL_ROWS_PER_SHEET: usize = 2;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DailyItem {
    pub date: String,
    pub purpose: String,
    pub amount_cents: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DailyForm {
    pub items: Vec<DailyItem>,
    pub subtotal_cents: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DailyPage {
    pub forms: Vec<DailyForm>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TravelRow {
    pub project_name: String,
    pub destination: String,
    pub date_range: String,
    pub flight_cents: i64,
    pub train_cents: i64,
    pub local_taxi_cents: i64,
    pub lodging_cents: i64,
    pub allowance_cents: i64,
    pub total_cents: i64,
    pub attachment_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EntertainmentForm {
    pub date: String,
    pub location: String,
    pub purpose: String,
    pub sub_type: String,
    pub amount_cents: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReimbursementPlan {
    pub daily_pages: Vec<DailyPage>,
    pub travel_rows: Vec<TravelRow>,
    pub entertainment_forms: Vec<EntertainmentForm>,
    pub grand_total_cents: i64,
}

fn daily_purpose_line(inv: &Invoice) -> String {
    if let Some(taxi) = &inv.taxi_meta {
        let route = format!("{} → {}", taxi.origin, taxi.destination);
        if taxi.itinerary_pdf_path.is_some() {
            return format!("{route}（网约车，附行程单）");
        }
        return route;
    }
    inv.description.clone()
}

fn build_daily_pages(invoices: &[Invoice]) -> Vec<DailyPage> {
    let items: Vec<DailyItem> = invoices
        .iter()
        .filter(|i| i.category == InvoiceCategory::Daily)
        .map(|i| DailyItem {
            date: i
                .effective_date()
                .map_or_else(String::new, |d| d.to_string()),
            purpose: daily_purpose_line(i),
            amount_cents: i.amount_cents,
        })
        .collect();

    let forms: Vec<DailyForm> = items
        .chunks(DAILY_ROWS_PER_FORM)
        .map(|chunk| DailyForm {
            subtotal_cents: chunk.iter().map(|it| it.amount_cents).sum(),
            items: chunk.to_vec(),
        })
        .collect();

    forms
        .chunks(DAILY_FORMS_PER_PAGE)
        .map(|chunk| DailyPage {
            forms: chunk.to_vec(),
        })
        .collect()
}

fn attachment_count_for(inv: &Invoice) -> usize {
    let has_itinerary = inv
        .taxi_meta
        .as_ref()
        .and_then(|t| t.itinerary_pdf_path.as_deref())
        .is_some_and(|p| !p.trim().is_empty());
    if has_itinerary { 2 } else { 1 }
}

fn build_travel_rows(invoices: &[Invoice]) -> Vec<TravelRow> {
    let mut grouped: BTreeMap<String, Vec<&Invoice>> = BTreeMap::new();
    for inv in invoices
        .iter()
        .filter(|i| i.category == InvoiceCategory::Travel)
    {
        let proj = inv
            .project_name
            .clone()
            .unwrap_or_else(|| "通用出差".to_string());
        grouped.entry(proj).or_default().push(inv);
    }

    grouped
        .into_iter()
        .map(|(project_name, group)| aggregate_travel_group(project_name, &group))
        .collect()
}

fn aggregate_travel_group(project_name: String, group: &[&Invoice]) -> TravelRow {
    let mut train_cents = 0_i64;
    let mut local_taxi_cents = 0_i64;
    let mut lodging_cents = 0_i64;
    let mut attachment_count = 0_usize;
    let mut dates: Vec<NaiveDate> = Vec::new();
    let mut destination = String::new();

    for inv in group {
        if let Some(d) = inv.effective_date() {
            dates.push(d);
        }
        attachment_count += attachment_count_for(inv);
        match inv.vendor_kind {
            InvoiceVendorKind::Railway12306 => {
                train_cents += inv.amount_cents;
                if destination.is_empty() {
                    if let Some(r) = &inv.rail_meta {
                        destination.clone_from(&r.to_station);
                    } else if let Some(arrow_pos) = inv.description.find('→') {
                        let left = inv.description[..arrow_pos].trim();
                        let city = left.split_whitespace().last().unwrap_or(left);
                        if !city.is_empty() {
                            destination = city.to_string();
                        }
                    }
                }
            }
            InvoiceVendorKind::Didi => local_taxi_cents += inv.amount_cents,
            InvoiceVendorKind::NuoNuo
            | InvoiceVendorKind::GenericVat
            | InvoiceVendorKind::ForeignReceipt => {
                lodging_cents += inv.amount_cents;
            }
        }
    }

    dates.sort_unstable();
    let date_range = match (dates.first(), dates.last()) {
        (Some(s), Some(e)) if s == e => s.to_string(),
        (Some(s), Some(e)) => format!("{s} ~ {e}"),
        _ => String::new(),
    };

    TravelRow {
        project_name,
        destination,
        date_range,
        flight_cents: 0,
        train_cents,
        local_taxi_cents,
        lodging_cents,
        allowance_cents: 0,
        total_cents: train_cents + local_taxi_cents + lodging_cents,
        attachment_count,
    }
}

fn build_entertainment_forms(invoices: &[Invoice]) -> Vec<EntertainmentForm> {
    invoices
        .iter()
        .filter(|i| i.category == InvoiceCategory::Entertainment)
        .map(|inv| {
            let meta = inv.entertainment_meta.as_ref();
            EntertainmentForm {
                date: inv
                    .effective_date()
                    .map_or_else(String::new, |d| d.to_string()),
                location: meta
                    .and_then(|m| m.location.clone())
                    .unwrap_or_else(|| inv.seller_name.clone()),
                purpose: meta
                    .and_then(|m| m.purpose.clone())
                    .unwrap_or_else(|| inv.description.clone()),
                sub_type: meta.map_or_else(|| "meal".to_string(), |m| m.sub_type.clone()),
                amount_cents: inv.amount_cents,
            }
        })
        .collect()
}

/// 按《报销贴票单据模板》规则生成三张表的分页与汇总计划（自动排除无票待冲抵记录，防金额重复）
pub fn build_reimbursement_plan(invoices: &[Invoice]) -> ReimbursementPlan {
    let reimbursable: Vec<Invoice> = invoices
        .iter()
        .filter(|i| i.role != InvoiceRole::UninvoicedExpense)
        .cloned()
        .collect();
    let daily_pages = build_daily_pages(&reimbursable);
    let travel_rows = build_travel_rows(&reimbursable);
    let entertainment_forms = build_entertainment_forms(&reimbursable);
    let grand_total_cents = reimbursable.iter().map(|i| i.amount_cents).sum();

    ReimbursementPlan {
        daily_pages,
        travel_rows,
        entertainment_forms,
        grand_total_cents,
    }
}
