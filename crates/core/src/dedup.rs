use std::collections::HashMap;
use uuid::Uuid;

use crate::fingerprint::compute_business_fingerprint;
use crate::model::{DedupMatch, DedupSeverity, HistoricalApproval, Invoice};

fn exact_keys_for_invoice(invoice: &Invoice) -> Vec<String> {
    let mut keys = Vec::new();
    if let Some(num) = &invoice.invoice_number {
        let trimmed = num.trim();
        if !trimmed.is_empty() {
            keys.push(trimmed.to_uppercase());
        }
    }
    if let Some(ticket) = invoice
        .rail_meta
        .as_ref()
        .and_then(|r| r.ticket_no.as_deref())
    {
        let trimmed = ticket.trim();
        if !trimmed.is_empty() {
            keys.push(trimmed.to_uppercase());
        }
    }
    keys
}

fn effective_fingerprint(invoice: &Invoice) -> String {
    if invoice.business_fingerprint.trim().is_empty() {
        compute_business_fingerprint(invoice)
    } else {
        invoice.business_fingerprint.clone()
    }
}

fn match_against_history(
    invoice: &Invoice,
    history_by_key: &HashMap<String, &HistoricalApproval>,
    history_by_fp: &HashMap<String, &HistoricalApproval>,
) -> Option<DedupMatch> {
    for key in exact_keys_for_invoice(invoice) {
        if let Some(hist) = history_by_key.get(&key) {
            return Some(DedupMatch {
                invoice_id: invoice.id,
                severity: DedupSeverity::ExactKey,
                reason: format!("发票号/客票号「{key}」命中历史审批「{}」", hist.instance_id),
                matched_approval_id: Some(hist.instance_id.clone()),
                matched_approval_summary: Some(hist.summary.clone()),
                matched_invoice_id: None,
            });
        }
    }

    let fp = effective_fingerprint(invoice);
    if let Some(hist) = history_by_fp.get(&fp) {
        return Some(DedupMatch {
            invoice_id: invoice.id,
            severity: DedupSeverity::BusinessFingerprint,
            reason: format!(
                "业务指纹命中历史审批「{}」（可能为补开票或跨期重复提交）",
                hist.instance_id
            ),
            matched_approval_id: Some(hist.instance_id.clone()),
            matched_approval_summary: Some(hist.summary.clone()),
            matched_invoice_id: None,
        });
    }

    None
}

/// 双层对账去重引擎：
/// 1. 仅将 `APPROVED` / `PENDING` 的历史审批视为已占用（`REJECTED` / `CANCELED` 不占坑）；
/// 2. 优先匹配强主键（发票号/电子客票号），其次匹配业务指纹（拦截 180 天补开票）；
/// 3. 同时检测同批次候选票内部重复。
pub fn reconcile_invoices(
    candidates: &[Invoice],
    history: &[HistoricalApproval],
) -> Vec<DedupMatch> {
    let mut history_by_key: HashMap<String, &HistoricalApproval> = HashMap::new();
    let mut history_by_fp: HashMap<String, &HistoricalApproval> = HashMap::new();

    for record in history.iter().filter(|h| h.is_active()) {
        if let Some(num) = &record.invoice_number {
            let key = num.trim().to_uppercase();
            if !key.is_empty() {
                history_by_key.insert(key, record);
            }
        }
        if let Some(fp) = &record.business_fingerprint {
            let trimmed = fp.trim();
            if !trimmed.is_empty() {
                history_by_fp.insert(trimmed.to_string(), record);
            }
        }
    }

    let mut matches = Vec::new();
    let mut seen_keys: HashMap<String, Uuid> = HashMap::new();
    let mut seen_fps: HashMap<String, Uuid> = HashMap::new();

    for invoice in candidates {
        if let Some(m) = match_against_history(invoice, &history_by_key, &history_by_fp) {
            matches.push(m);
            continue;
        }

        let keys = exact_keys_for_invoice(invoice);
        if let Some((dup_key, prev_id)) = keys
            .iter()
            .find_map(|k| seen_keys.get(k).map(|id| (k, *id)))
        {
            matches.push(DedupMatch {
                invoice_id: invoice.id,
                severity: DedupSeverity::ExactKey,
                reason: format!("同批次内发票号/客票号「{dup_key}」重复"),
                matched_approval_id: None,
                matched_approval_summary: None,
                matched_invoice_id: Some(prev_id),
            });
            continue;
        }

        let fp = effective_fingerprint(invoice);
        if let Some(&prev_id) = seen_fps.get(&fp) {
            matches.push(DedupMatch {
                invoice_id: invoice.id,
                severity: DedupSeverity::BusinessFingerprint,
                reason: "同批次内业务指纹重复（日期/行程/金额一致）".to_string(),
                matched_approval_id: None,
                matched_approval_summary: None,
                matched_invoice_id: Some(prev_id),
            });
            continue;
        }

        for k in keys {
            seen_keys.insert(k, invoice.id);
        }
        seen_fps.insert(fp, invoice.id);
    }

    matches
}
