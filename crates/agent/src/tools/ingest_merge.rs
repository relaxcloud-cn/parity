use invoice_core::db::Ledger;
use invoice_core::dedup::reconcile_invoices;
use invoice_core::fingerprint::compute_business_fingerprint;
use invoice_core::model::{
    DedupMatch, HistoricalApproval, Invoice, InvoiceCategory, InvoiceStatus, InvoiceVendorKind,
};

fn is_generic_skip_desc(desc: &str) -> bool {
    let trimmed = desc.trim();
    if trimmed.is_empty() {
        return true;
    }
    let short = trimmed.chars().count() <= 24;
    short
        && (trimmed.contains("跳过")
            || trimmed.contains("已排除")
            || trimmed.contains("重复票据")
            || trimmed.contains("重复报销"))
}

fn merge_attachments(
    inv: &mut Invoice,
    prev_file_path: String,
    prev_extras: Vec<String>,
    remove_extras: &[String],
) {
    if inv.file_path.trim().is_empty() {
        inv.file_path = prev_file_path;
    }
    let mut merged_extras = prev_extras;
    for path in inv.extra_attachments.drain(..) {
        let trimmed = path.trim();
        if !trimmed.is_empty()
            && trimmed != inv.file_path.trim()
            && !merged_extras.iter().any(|p| p == trimmed)
        {
            merged_extras.push(trimmed.to_string());
        }
    }
    if !remove_extras.is_empty() {
        merged_extras.retain(|existing| {
            let file_name = std::path::Path::new(existing)
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or(existing.as_str());
            !remove_extras
                .iter()
                .any(|rem| rem == existing || rem == file_name)
        });
    }
    inv.extra_attachments = merged_extras;
}

fn find_previous_invoice(
    guard: &Ledger,
    inv: &Invoice,
    has_explicit_id: bool,
) -> Option<(Invoice, bool)> {
    let same_batch_prev = if has_explicit_id {
        guard.get_invoice(inv.id).ok().flatten()
    } else {
        inv.batch_id.as_deref().and_then(|bid| {
            guard
                .list_invoices_by_batch(bid, None)
                .ok()?
                .into_iter()
                .find(|e| {
                    (inv.invoice_number.is_some() && e.invoice_number == inv.invoice_number)
                        || e.business_fingerprint == inv.business_fingerprint
                })
        })
    };
    match same_batch_prev {
        Some(p) => Some((p, true)),
        None if inv.status == InvoiceStatus::SkippedDuplicate => {
            guard.list_invoices(None).ok().and_then(|list| {
                list.into_iter()
                    .find(|e| {
                        e.batch_id != inv.batch_id
                            && !is_generic_skip_desc(&e.description)
                            && ((inv.invoice_number.is_some()
                                && e.invoice_number == inv.invoice_number)
                                || (e.seller_name == inv.seller_name
                                    && e.amount_cents == inv.amount_cents))
                    })
                    .map(|hist| (hist, false))
            })
        }
        None => None,
    }
}

pub(crate) fn merge_existing_invoice(
    guard: &Ledger,
    inv: &mut Invoice,
    has_explicit_id: bool,
    has_explicit_status: bool,
    remove_extras: &[String],
) {
    let Some((prev, adopt_id)) = find_previous_invoice(guard, inv, has_explicit_id) else {
        return;
    };

    if adopt_id {
        inv.id = prev.id;
        inv.batch_id = inv.batch_id.take().or(prev.batch_id);
        inv.approval_instance_id = inv
            .approval_instance_id
            .take()
            .or(prev.approval_instance_id);
        if !has_explicit_status {
            inv.status = prev.status;
        }
    }
    if (inv.source_ref.trim().is_empty() || inv.source_ref == "agent_upsert")
        && !prev.source_ref.trim().is_empty()
    {
        inv.source_ref = prev.source_ref;
    }
    if inv.vendor_kind == InvoiceVendorKind::GenericVat {
        inv.vendor_kind = prev.vendor_kind;
    }
    inv.invoice_number = inv.invoice_number.take().or(prev.invoice_number);
    inv.invoice_code = inv.invoice_code.take().or(prev.invoice_code);
    inv.issue_date = inv.issue_date.or(prev.issue_date);
    inv.service_date = inv.service_date.or(prev.service_date);
    inv.tax_cents = inv.tax_cents.or(prev.tax_cents);
    inv.buyer_name = inv.buyer_name.take().or(prev.buyer_name);
    inv.buyer_tax_id = inv.buyer_tax_id.take().or(prev.buyer_tax_id);
    inv.item_name = inv.item_name.take().or(prev.item_name);
    if inv.category == InvoiceCategory::NeedsReview {
        inv.category = prev.category;
    }
    inv.project_name = inv.project_name.take().or(prev.project_name);
    merge_attachments(inv, prev.file_path, prev.extra_attachments, remove_extras);
    inv.taxi_meta = inv.taxi_meta.take().or(prev.taxi_meta);
    inv.rail_meta = inv.rail_meta.take().or(prev.rail_meta);
    inv.entertainment_meta = inv.entertainment_meta.take().or(prev.entertainment_meta);
    inv.substitute_meta = inv.substitute_meta.take().or(prev.substitute_meta);
    if !prev.description.trim().is_empty()
        && !is_generic_skip_desc(&prev.description)
        && (inv.description.trim().is_empty()
            || (inv.status == InvoiceStatus::SkippedDuplicate
                && is_generic_skip_desc(&inv.description)))
    {
        inv.description = prev.description;
    }
    inv.business_fingerprint = compute_business_fingerprint(inv);
}

pub(crate) fn find_historical_duplicate(guard: &Ledger, inv: &Invoice) -> Option<DedupMatch> {
    let mut history = guard.list_historical_approvals().unwrap_or_default();
    if let Ok(submitted) = guard.list_invoices(Some(InvoiceStatus::Submitted)) {
        for sub in submitted {
            if inv.batch_id.as_deref() == sub.batch_id.as_deref() && sub.id == inv.id {
                continue;
            }
            let inst_id = sub
                .approval_instance_id
                .clone()
                .unwrap_or_else(|| format!("reimbursed:{}", sub.id));
            if !history.iter().any(|h| h.instance_id == inst_id) {
                history.push(HistoricalApproval {
                    instance_id: inst_id,
                    provider: "reimbursed_ledger".to_string(),
                    title: format!("已报销台账 · {}", sub.seller_name),
                    status: "APPROVED".to_string(),
                    submitted_at: sub.created_at,
                    amount_cents: sub.amount_cents,
                    invoice_number: sub.invoice_number.clone(),
                    business_fingerprint: Some(sub.business_fingerprint.clone()),
                    summary: sub.description.clone(),
                });
            }
        }
    }
    reconcile_invoices(std::slice::from_ref(inv), &history)
        .into_iter()
        .next()
}
