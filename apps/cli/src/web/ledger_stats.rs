use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::{Arc, Mutex};

use axum::Json;
use axum::extract::{Query, State};
use chrono::{Datelike, NaiveDate, Utc};
use invoice_core::db::Ledger;
use invoice_core::model::{Invoice, InvoiceCategory, InvoiceRole, InvoiceStatus};

use crate::web::ledger_stats_dto::AdvanceAcc;
pub use crate::web::ledger_stats_dto::{
    AdvanceExposureDto, CategoryBreakdownDto, LedgerStatsPayload, LedgerStatsQuery,
    MonthlyTrendPointDto, PeriodSummaryDto, RankItemDto,
};
use crate::web::server::ServerState;
use crate::web::session::format_cents_yuan;

struct LedgerEntry {
    amount_cents: i64,
    is_pending: bool,
    effective_date: NaiveDate,
    category: Option<InvoiceCategory>,
    project_name: Option<String>,
    vendor: String,
    batch_id: Option<String>,
    has_invoice_number: bool,
}

#[derive(Debug, Clone, Copy)]
enum DateWindow {
    All,
    Month(i32, u32),
    Quarter(i32, u32),
    Year(i32),
}

impl DateWindow {
    fn contains(self, d: NaiveDate) -> bool {
        match self {
            Self::All => true,
            Self::Month(y, m) => d.year() == y && d.month() == m,
            Self::Quarter(y, q) => d.year() == y && (d.month() - 1) / 3 + 1 == q,
            Self::Year(y) => d.year() == y,
        }
    }
}

pub async fn get_ledger_stats(
    State(state): State<ServerState>,
    Query(query): Query<LedgerStatsQuery>,
) -> Json<LedgerStatsPayload> {
    let today = Utc::now().date_naive();
    Json(compute_ledger_stats(&state.ledger, &query, today))
}

pub fn compute_ledger_stats(
    ledger: &Arc<Mutex<Ledger>>,
    query: &LedgerStatsQuery,
    today: NaiveDate,
) -> LedgerStatsPayload {
    let date_basis = match query.date_basis.as_deref() {
        Some("submitted") => "submitted",
        _ => "service",
    };
    let (window, prev_window, period_label, selected_month) = resolve_window(query, today);
    let (entries, advance) = load_entries_and_advance(ledger, date_basis);

    let total_ledger_count = entries.len();
    let total_protected_count = entries.iter().filter(|e| e.has_invoice_number).count();

    let in_window: Vec<&LedgerEntry> = entries
        .iter()
        .filter(|e| window.contains(e.effective_date))
        .collect();
    let prev_approved_cents = prev_window.map(|pw| {
        entries
            .iter()
            .filter(|e| !e.is_pending && pw.contains(e.effective_date))
            .map(|e| e.amount_cents)
            .sum::<i64>()
    });

    let summary = build_summary(
        &in_window,
        prev_approved_cents,
        total_ledger_count,
        total_protected_count,
    );
    let monthly_trend = build_monthly_trend(&entries);
    let approved_in_window: Vec<&LedgerEntry> =
        in_window.into_iter().filter(|e| !e.is_pending).collect();

    LedgerStatsPayload {
        period_label,
        date_basis: date_basis.to_string(),
        selected_month,
        summary,
        advance,
        monthly_trend,
        category_breakdown: build_category_breakdown(&approved_in_window),
        top_projects: build_top_rankings(&approved_in_window, |e| e.project_name.as_deref()),
        top_vendors: build_top_rankings(&approved_in_window, |e| {
            let v = e.vendor.trim();
            (!v.is_empty()).then_some(v)
        }),
    }
}

fn prev_month(y: i32, m: u32) -> (i32, u32) {
    if m == 1 { (y - 1, 12) } else { (y, m - 1) }
}

fn parse_year_month(raw: &str) -> Option<(i32, u32)> {
    let mut parts = raw.trim().split('-');
    let y: i32 = parts.next()?.parse().ok()?;
    let m: u32 = parts.next()?.parse().ok()?;
    if parts.next().is_some() || !(1..=12).contains(&m) {
        return None;
    }
    Some((y, m))
}

fn resolve_window(
    query: &LedgerStatsQuery,
    today: NaiveDate,
) -> (DateWindow, Option<DateWindow>, String, Option<String>) {
    if let Some(raw) = query.month.as_deref()
        && let Some((y, m)) = parse_year_month(raw)
    {
        let (py, pm) = prev_month(y, m);
        return (
            DateWindow::Month(y, m),
            Some(DateWindow::Month(py, pm)),
            format!("{y}年{m:02}月"),
            Some(format!("{y:04}-{m:02}")),
        );
    }
    match query.period.as_deref().unwrap_or("all") {
        "this_month" => {
            let (y, m) = (today.year(), today.month());
            let (py, pm) = prev_month(y, m);
            (
                DateWindow::Month(y, m),
                Some(DateWindow::Month(py, pm)),
                format!("本月（{y}年{m:02}月）"),
                None,
            )
        }
        "last_month" => {
            let (y, m) = prev_month(today.year(), today.month());
            let (py, pm) = prev_month(y, m);
            (
                DateWindow::Month(y, m),
                Some(DateWindow::Month(py, pm)),
                format!("上月（{y}年{m:02}月）"),
                None,
            )
        }
        "this_quarter" => {
            let y = today.year();
            let q = (today.month() - 1) / 3 + 1;
            let (py, pq) = if q == 1 { (y - 1, 4) } else { (y, q - 1) };
            (
                DateWindow::Quarter(y, q),
                Some(DateWindow::Quarter(py, pq)),
                format!("{y}年 Q{q}"),
                None,
            )
        }
        "this_year" => {
            let y = today.year();
            (
                DateWindow::Year(y),
                Some(DateWindow::Year(y - 1)),
                format!("{y}年"),
                None,
            )
        }
        _ => (DateWindow::All, None, "全部账期".to_string(), None),
    }
}

pub(crate) fn is_submitted_invoice_in_flight(
    inv: &Invoice,
    batch_settled: &HashMap<String, bool>,
    hist_status: &HashMap<String, String>,
) -> bool {
    if let Some(bid) = inv.batch_id.as_deref()
        && let Some(&settled) = batch_settled.get(bid)
    {
        return !settled;
    }
    inv.approval_instance_id
        .as_deref()
        .and_then(|id| hist_status.get(id))
        .is_some_and(|st| st == "PENDING")
}

fn load_entries_and_advance(
    ledger: &Arc<Mutex<Ledger>>,
    date_basis: &str,
) -> (Vec<LedgerEntry>, AdvanceExposureDto) {
    let Ok(guard) = ledger.lock() else {
        return (Vec::new(), AdvanceAcc::default().finish());
    };
    let all_invoices = guard.list_invoices(None).unwrap_or_default();
    let historical = guard.list_historical_approvals().unwrap_or_default();
    let sessions = guard.list_workbench_sessions().unwrap_or_default();
    let mut batch_titles: HashMap<String, String> = sessions
        .iter()
        .map(|s| (s.thread_id.clone(), s.title.clone()))
        .collect();
    batch_titles.insert(invoice_core::db::INBOX_BATCH_ID.into(), "待报销票夹".into());
    let batch_settled: HashMap<String, bool> = sessions
        .into_iter()
        .map(|s| (s.thread_id, s.settled_at.is_some()))
        .collect();
    let hist_status: HashMap<String, String> = historical
        .iter()
        .map(|h| (h.instance_id.clone(), h.status.clone()))
        .collect();

    let mut entries = Vec::new();
    let mut seen_keys = HashSet::new();
    let mut advance_acc = AdvanceAcc::default();

    for inv in all_invoices {
        if inv.status == InvoiceStatus::Submitted {
            seen_keys.insert(format!("manual:{}", inv.id));
            if let Some(inst) = &inv.approval_instance_id {
                seen_keys.insert(inst.clone());
            }
            let submitted_date = inv.created_at.date_naive();
            let effective_date = if date_basis == "submitted" {
                submitted_date
            } else {
                inv.effective_date().unwrap_or(submitted_date)
            };
            let in_flight = is_submitted_invoice_in_flight(&inv, &batch_settled, &hist_status);
            entries.push(LedgerEntry {
                amount_cents: inv.amount_cents,
                is_pending: in_flight,
                effective_date,
                category: Some(inv.category),
                project_name: inv.project_name,
                vendor: inv.seller_name,
                batch_id: inv.batch_id,
                has_invoice_number: inv.invoice_number.is_some(),
            });
        } else if inv.role != InvoiceRole::UninvoicedExpense
            && matches!(
                inv.status,
                InvoiceStatus::Confirmed | InvoiceStatus::Pending | InvoiceStatus::NeedsInput
            )
        {
            advance_acc.push(&inv, &batch_titles);
        }
    }

    for hist in historical {
        if !hist.is_active() || seen_keys.contains(&hist.instance_id) {
            continue;
        }
        seen_keys.insert(hist.instance_id.clone());
        entries.push(LedgerEntry {
            amount_cents: hist.amount_cents,
            is_pending: hist.status == "PENDING",
            effective_date: hist.submitted_at.date_naive(),
            category: None,
            project_name: None,
            vendor: hist.title,
            batch_id: None,
            has_invoice_number: hist.invoice_number.is_some(),
        });
    }

    (entries, advance_acc.finish())
}

fn build_summary(
    in_window: &[&LedgerEntry],
    prev_approved_cents: Option<i64>,
    total_ledger_count: usize,
    total_protected_count: usize,
) -> PeriodSummaryDto {
    let mut approved_cents = 0_i64;
    let mut approved_count = 0_usize;
    let mut max_approved = 0_i64;
    let mut in_flight_cents = 0_i64;
    let mut in_flight_count = 0_usize;
    let mut batches = HashSet::new();

    for e in in_window {
        if let Some(b) = e.batch_id.as_deref() {
            batches.insert(b);
        }
        if e.is_pending {
            in_flight_cents += e.amount_cents;
            in_flight_count += 1;
        } else {
            approved_cents += e.amount_cents;
            approved_count += 1;
            if e.amount_cents > max_approved {
                max_approved = e.amount_cents;
            }
        }
    }

    let avg_cents = if approved_count > 0 {
        approved_cents / i64::try_from(approved_count).unwrap_or(1)
    } else {
        0
    };
    let (mom_delta_yuan, mom_delta_pct_label, mom_positive) =
        compute_mom(approved_cents, prev_approved_cents);

    PeriodSummaryDto {
        approved_cents,
        approved_yuan: format_cents_yuan(approved_cents),
        approved_count,
        in_flight_cents,
        in_flight_yuan: format_cents_yuan(in_flight_cents),
        in_flight_count,
        batch_count: batches.len(),
        total_ledger_count,
        total_protected_count,
        avg_amount_yuan: format_cents_yuan(avg_cents),
        max_amount_yuan: format_cents_yuan(max_approved),
        mom_delta_yuan,
        mom_delta_pct_label,
        mom_positive,
    }
}

fn compute_mom(current: i64, prev: Option<i64>) -> (Option<String>, Option<String>, Option<bool>) {
    let Some(prev_val) = prev else {
        return (None, None, None);
    };
    let delta = current - prev_val;
    let sign = match delta.cmp(&0) {
        std::cmp::Ordering::Greater => "+",
        std::cmp::Ordering::Less => "-",
        std::cmp::Ordering::Equal => "",
    };
    let delta_yuan = format!("{sign}{}", format_cents_yuan(delta.abs()));
    let pct_label = if prev_val > 0 {
        let abs_tenths = (delta.abs().saturating_mul(1000) + prev_val / 2) / prev_val;
        Some(format!("{sign}{}.{}%", abs_tenths / 10, abs_tenths % 10))
    } else {
        None
    };
    (Some(delta_yuan), pct_label, Some(delta >= 0))
}

fn build_monthly_trend(entries: &[LedgerEntry]) -> Vec<MonthlyTrendPointDto> {
    let mut map: BTreeMap<(i32, u32), MonthlyTrendPointDto> = BTreeMap::new();
    for e in entries {
        let key = (e.effective_date.year(), e.effective_date.month());
        let item = map.entry(key).or_insert_with(|| MonthlyTrendPointDto {
            month: format!("{:04}-{:02}", key.0, key.1),
            label: format!("{}月", key.1),
            approved_cents: 0,
            approved_yuan: String::new(),
            approved_count: 0,
            in_flight_cents: 0,
            in_flight_yuan: String::new(),
            in_flight_count: 0,
            total_cents: 0,
            total_yuan: String::new(),
            daily_cents: 0,
            travel_cents: 0,
            entertainment_cents: 0,
            other_cents: 0,
        });
        if e.is_pending {
            item.in_flight_cents += e.amount_cents;
            item.in_flight_count += 1;
        } else {
            item.approved_cents += e.amount_cents;
            item.approved_count += 1;
            match e.category {
                Some(InvoiceCategory::Daily) => item.daily_cents += e.amount_cents,
                Some(InvoiceCategory::Travel) => item.travel_cents += e.amount_cents,
                Some(InvoiceCategory::Entertainment) => item.entertainment_cents += e.amount_cents,
                _ => item.other_cents += e.amount_cents,
            }
        }
        item.total_cents += e.amount_cents;
    }

    let mut points: Vec<MonthlyTrendPointDto> = map
        .into_values()
        .map(|mut p| {
            p.approved_yuan = format_cents_yuan(p.approved_cents);
            p.in_flight_yuan = format_cents_yuan(p.in_flight_cents);
            p.total_yuan = format_cents_yuan(p.total_cents);
            p
        })
        .collect();
    if points.len() > 12 {
        points = points.split_off(points.len() - 12);
    }
    points
}

fn build_category_breakdown(approved: &[&LedgerEntry]) -> Vec<CategoryBreakdownDto> {
    let total: i64 = approved.iter().map(|e| e.amount_cents).sum();
    let specs = [
        ("daily", "日常费用"),
        ("travel", "差旅费用"),
        ("entertainment", "业务招待"),
        ("other", "历史同步 / 其他"),
    ];
    let mut buckets: HashMap<&str, (i64, usize)> = HashMap::new();
    for e in approved {
        let key = match e.category {
            Some(InvoiceCategory::Daily) => "daily",
            Some(InvoiceCategory::Travel) => "travel",
            Some(InvoiceCategory::Entertainment) => "entertainment",
            _ => "other",
        };
        let entry = buckets.entry(key).or_insert((0, 0));
        entry.0 += e.amount_cents;
        entry.1 += 1;
    }

    specs
        .into_iter()
        .filter_map(|(key, label)| {
            let &(amount_cents, count) = buckets.get(key)?;
            (count > 0).then(|| CategoryBreakdownDto {
                key: key.to_string(),
                label: label.to_string(),
                amount_cents,
                amount_yuan: format_cents_yuan(amount_cents),
                count,
                share_pct: format_share_pct(amount_cents, total),
                share_ratio: cents_ratio(amount_cents, total),
            })
        })
        .collect()
}

fn build_top_rankings<F>(approved: &[&LedgerEntry], key_fn: F) -> Vec<RankItemDto>
where
    F: Fn(&LedgerEntry) -> Option<&str>,
{
    let total: i64 = approved.iter().map(|e| e.amount_cents).sum();
    let mut map: HashMap<String, (i64, usize)> = HashMap::new();
    for e in approved {
        if let Some(raw) = key_fn(e) {
            let trimmed = raw.trim();
            if !trimmed.is_empty() {
                let entry = map.entry(trimmed.to_string()).or_insert((0, 0));
                entry.0 += e.amount_cents;
                entry.1 += 1;
            }
        }
    }
    let mut items: Vec<RankItemDto> = map
        .into_iter()
        .map(|(name, (amount_cents, count))| RankItemDto {
            name,
            amount_cents,
            amount_yuan: format_cents_yuan(amount_cents),
            count,
            share_pct: format_share_pct(amount_cents, total),
            share_ratio: cents_ratio(amount_cents, total),
        })
        .collect();
    items.sort_by(|a, b| {
        b.amount_cents
            .cmp(&a.amount_cents)
            .then_with(|| a.name.cmp(&b.name))
    });
    items.truncate(6);
    items
}

fn format_share_pct(part: i64, total: i64) -> String {
    if total <= 0 || part <= 0 {
        return "0.0%".to_string();
    }
    let tenths = (part.saturating_mul(1000) + total / 2) / total;
    format!("{}.{}%", tenths / 10, tenths % 10)
}

#[allow(clippy::cast_precision_loss)]
fn cents_ratio(part: i64, total: i64) -> f64 {
    if total <= 0 || part <= 0 {
        return 0.0;
    }
    (part as f64 / total as f64).clamp(0.0, 1.0)
}

#[cfg(test)]
#[path = "ledger_stats_tests.rs"]
mod tests;
