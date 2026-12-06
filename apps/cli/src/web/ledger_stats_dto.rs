use std::collections::HashMap;

use invoice_core::model::{Invoice, InvoiceStatus};
use serde::{Deserialize, Serialize};

use crate::web::session::format_cents_yuan;

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LedgerStatsQuery {
    pub period: Option<String>,
    pub date_basis: Option<String>,
    pub month: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LedgerStatsPayload {
    pub period_label: String,
    pub date_basis: String,
    pub selected_month: Option<String>,
    pub summary: PeriodSummaryDto,
    pub advance: AdvanceExposureDto,
    pub monthly_trend: Vec<MonthlyTrendPointDto>,
    pub category_breakdown: Vec<CategoryBreakdownDto>,
    pub top_projects: Vec<RankItemDto>,
    pub top_vendors: Vec<RankItemDto>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PeriodSummaryDto {
    pub approved_cents: i64,
    pub approved_yuan: String,
    pub approved_count: usize,
    pub in_flight_cents: i64,
    pub in_flight_yuan: String,
    pub in_flight_count: usize,
    pub batch_count: usize,
    pub total_ledger_count: usize,
    pub total_protected_count: usize,
    pub avg_amount_yuan: String,
    pub max_amount_yuan: String,
    pub mom_delta_yuan: Option<String>,
    pub mom_delta_pct_label: Option<String>,
    pub mom_positive: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AdvanceBatchDto {
    pub batch_id: String,
    pub batch_title: String,
    pub count: usize,
    pub amount_cents: i64,
    pub amount_yuan: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AdvanceExposureDto {
    pub total_cents: i64,
    pub total_yuan: String,
    pub total_count: usize,
    pub confirmed_cents: i64,
    pub confirmed_yuan: String,
    pub confirmed_count: usize,
    pub pending_cents: i64,
    pub pending_yuan: String,
    pub pending_count: usize,
    pub batch_count: usize,
    pub batches: Vec<AdvanceBatchDto>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MonthlyTrendPointDto {
    pub month: String,
    pub label: String,
    pub approved_cents: i64,
    pub approved_yuan: String,
    pub approved_count: usize,
    pub in_flight_cents: i64,
    pub in_flight_yuan: String,
    pub in_flight_count: usize,
    pub total_cents: i64,
    pub total_yuan: String,
    pub daily_cents: i64,
    pub travel_cents: i64,
    pub entertainment_cents: i64,
    pub other_cents: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CategoryBreakdownDto {
    pub key: String,
    pub label: String,
    pub amount_cents: i64,
    pub amount_yuan: String,
    pub count: usize,
    pub share_pct: String,
    pub share_ratio: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RankItemDto {
    pub name: String,
    pub amount_cents: i64,
    pub amount_yuan: String,
    pub count: usize,
    pub share_pct: String,
    pub share_ratio: f64,
}

#[derive(Default)]
pub(crate) struct AdvanceAcc {
    confirmed_cents: i64,
    confirmed_count: usize,
    pending_cents: i64,
    pending_count: usize,
    by_batch: HashMap<String, (String, usize, i64)>,
}

impl AdvanceAcc {
    pub(crate) fn push(&mut self, inv: &Invoice, batch_titles: &HashMap<String, String>) {
        if inv.status == InvoiceStatus::Confirmed {
            self.confirmed_cents += inv.amount_cents;
            self.confirmed_count += 1;
        } else {
            self.pending_cents += inv.amount_cents;
            self.pending_count += 1;
        }
        if let Some(bid) = inv.batch_id.as_ref() {
            let title = batch_titles
                .get(bid)
                .cloned()
                .unwrap_or_else(|| "未命名批次".to_string());
            let entry = self
                .by_batch
                .entry(bid.clone())
                .or_insert_with(|| (title, 0, 0));
            entry.1 += 1;
            entry.2 += inv.amount_cents;
        }
    }

    pub(crate) fn finish(self) -> AdvanceExposureDto {
        let total_cents = self.confirmed_cents + self.pending_cents;
        let total_count = self.confirmed_count + self.pending_count;
        let batch_count = self.by_batch.len();
        let mut batches: Vec<AdvanceBatchDto> = self
            .by_batch
            .into_iter()
            .map(
                |(batch_id, (batch_title, count, amount_cents))| AdvanceBatchDto {
                    batch_id,
                    batch_title,
                    count,
                    amount_cents,
                    amount_yuan: format_cents_yuan(amount_cents),
                },
            )
            .collect();
        batches.sort_by(|a, b| b.amount_cents.cmp(&a.amount_cents));
        batches.truncate(4);
        AdvanceExposureDto {
            total_cents,
            total_yuan: format_cents_yuan(total_cents),
            total_count,
            confirmed_cents: self.confirmed_cents,
            confirmed_yuan: format_cents_yuan(self.confirmed_cents),
            confirmed_count: self.confirmed_count,
            pending_cents: self.pending_cents,
            pending_yuan: format_cents_yuan(self.pending_cents),
            pending_count: self.pending_count,
            batch_count,
            batches,
        }
    }
}
