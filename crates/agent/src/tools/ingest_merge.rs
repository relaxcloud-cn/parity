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

fn is_pending_cloud_placeholder(inv: &Invoice) -> bool {
    inv.amount_cents == 0 && inv.source_ref.trim().starts_with("https://")
}

fn find_cloud_placeholder<'a>(
    batch_rows: &'a [Invoice],
    incoming: &Invoice,
) -> Option<&'a Invoice> {
    if incoming.amount_cents <= 0 {
        return None;
    }
    let placeholders: Vec<&Invoice> = batch_rows
        .iter()
        .filter(|e| is_pending_cloud_placeholder(e))
        .collect();
    if placeholders.is_empty() {
        return None;
    }
    if placeholders.len() == 1 {
        return Some(placeholders[0]);
    }
    let seller = incoming.seller_name.trim();
    placeholders.into_iter().find(|e| {
        (!seller.is_empty()
            && (e.seller_name.contains(seller) || seller.contains(e.seller_name.trim())))
            || (incoming.invoice_number.is_some() && e.invoice_number == incoming.invoice_number)
    })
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
            let batch_rows = guard.list_invoices_by_batch(bid, None).ok()?;
            batch_rows
                .iter()
                .find(|e| {
                    (inv.invoice_number.is_some() && e.invoice_number == inv.invoice_number)
                        || e.business_fingerprint == inv.business_fingerprint
                })
                .or_else(|| find_cloud_placeholder(&batch_rows, inv))
                .cloned()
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

    let replacing_cloud_placeholder = is_pending_cloud_placeholder(&prev) && inv.amount_cents > 0;
    if adopt_id {
        inv.id = prev.id;
        inv.batch_id = inv.batch_id.take().or(prev.batch_id);
        inv.approval_instance_id = inv
            .approval_instance_id
            .take()
            .or(prev.approval_instance_id);
        if !has_explicit_status && prev.amount_cents > 0 {
            inv.status = prev.status;
        }
    }
    if !replacing_cloud_placeholder
        && (inv.source_ref.trim().is_empty() || inv.source_ref == "agent_upsert")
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
    inv.expense_type = inv.expense_type.take().or(prev.expense_type);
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
    if let Ok(all_invoices) = guard.list_invoices(None) {
        for other in all_invoices {
            if other.id == inv.id {
                continue;
            }
            let same_batch = other.batch_id.as_deref() == inv.batch_id.as_deref();
            let is_reimbursed_or_other_active = other.status == InvoiceStatus::Submitted
                || (!same_batch && other.status == InvoiceStatus::Confirmed);
            if !is_reimbursed_or_other_active {
                continue;
            }
            let status_label = if other.status == InvoiceStatus::Submitted {
                "已报销台账"
            } else {
                "其他报销批次"
            };
            history.push(HistoricalApproval {
                instance_id: format!("ledger:{}", other.id),
                provider: "reimbursed_ledger".to_string(),
                title: format!("{status_label} · {}", other.seller_name),
                status: "APPROVED".to_string(),
                submitted_at: other.created_at,
                amount_cents: other.amount_cents,
                invoice_number: other.invoice_number.clone(),
                business_fingerprint: Some(other.business_fingerprint.clone()),
                summary: other.description.clone(),
            });
        }
    }
    reconcile_invoices(std::slice::from_ref(inv), &history)
        .into_iter()
        .next()
}

#[cfg(test)]
mod tests {
    use chrono::Utc;
    use invoice_core::db::INBOX_BATCH_ID;
    use invoice_core::model::InvoiceRole;
    use uuid::Uuid;

    use super::*;

    fn sample_invoice(seller_name: &str, amount_cents: i64) -> Invoice {
        let mut inv = Invoice {
            id: Uuid::new_v4(),
            batch_id: Some(INBOX_BATCH_ID.to_string()),
            approval_instance_id: None,
            source_ref: "agent_upsert".to_string(),
            file_path: "data/uploads/sample.pdf".to_string(),
            extra_attachments: Vec::new(),
            invoice_code: None,
            invoice_number: None,
            issue_date: None,
            service_date: None,
            seller_name: seller_name.to_string(),
            buyer_name: None,
            buyer_tax_id: None,
            amount_cents,
            tax_cents: None,
            item_name: None,
            category: InvoiceCategory::Daily,
            expense_type: None,
            project_name: None,
            description: "餐饮费".to_string(),
            vendor_kind: InvoiceVendorKind::GenericVat,
            role: InvoiceRole::Normal,
            taxi_meta: None,
            rail_meta: None,
            entertainment_meta: None,
            substitute_meta: None,
            status: InvoiceStatus::Confirmed,
            business_fingerprint: String::new(),
            created_at: Utc::now(),
        };
        inv.business_fingerprint = compute_business_fingerprint(&inv);
        inv
    }

    #[test]
    fn real_pdf_replaces_zero_amount_qr_placeholder_instead_of_duplicating() {
        let ledger = Ledger::open_in_memory().expect("in-memory ledger");
        let now = Utc::now();
        let mut placeholder = sample_invoice("云端开票商户（税号 91110000MA00TEST01）", 0);
        placeholder.source_ref = "https://nnfp.jss.com.cn/mock-order".to_string();
        placeholder.invoice_number = Some("26102914014103608286".to_string());
        placeholder.category = InvoiceCategory::NeedsReview;
        placeholder.status = InvoiceStatus::Pending;
        let placeholder_id = placeholder.id;
        ledger
            .upsert_invoice(&placeholder, now)
            .expect("insert placeholder");

        let mut real = sample_invoice("示例餐饮管理有限公司", 5000);
        real.invoice_number = Some("26132000003559085641".to_string());
        merge_existing_invoice(&ledger, &mut real, false, false, &[]);
        ledger
            .upsert_invoice(&real, now)
            .expect("upsert real invoice");

        let rows = ledger
            .list_invoices_by_batch(INBOX_BATCH_ID, None)
            .expect("list inbox");
        assert_eq!(
            rows.len(),
            1,
            "should replace placeholder instead of duplicating"
        );
        assert_eq!(rows[0].id, placeholder_id);
        assert_eq!(rows[0].amount_cents, 5000);
        assert_eq!(rows[0].seller_name, "示例餐饮管理有限公司");
        assert_eq!(rows[0].status, InvoiceStatus::Confirmed);
        assert!(!rows[0].source_ref.starts_with("https://"));
    }

    #[test]
    fn duplicate_detection_catches_shared_approval_instance_and_other_confirmed_batch() {
        let ledger = Ledger::open_in_memory().expect("in-memory ledger");
        let now = Utc::now();

        // 两张已提交发票共享同一个飞书审批单号
        let mut sub1 = sample_invoice("示例出行", 10_000);
        sub1.batch_id = Some("batch-dec".to_string());
        sub1.status = InvoiceStatus::Submitted;
        sub1.invoice_number = Some("26110000000000000001".to_string());
        sub1.approval_instance_id = Some("INST-SHARED".to_string());
        sub1.business_fingerprint = compute_business_fingerprint(&sub1);
        ledger.upsert_invoice(&sub1, now).expect("insert sub1");

        let mut sub2 = sample_invoice("示例科技", 20_000);
        sub2.batch_id = Some("batch-dec".to_string());
        sub2.status = InvoiceStatus::Submitted;
        sub2.invoice_number = Some("26110000000000000002".to_string());
        sub2.approval_instance_id = Some("INST-SHARED".to_string());
        sub2.business_fingerprint = compute_business_fingerprint(&sub2);
        ledger.upsert_invoice(&sub2, now).expect("insert sub2");

        // 另一张在其他批次里处于 confirmed 状态
        let mut other_confirmed = sample_invoice("示例酒店", 30_000);
        other_confirmed.batch_id = Some("batch-nov".to_string());
        other_confirmed.status = InvoiceStatus::Confirmed;
        other_confirmed.invoice_number = Some("26110000000000000003".to_string());
        other_confirmed.business_fingerprint = compute_business_fingerprint(&other_confirmed);
        ledger
            .upsert_invoice(&other_confirmed, now)
            .expect("insert other_confirmed");

        // 票夹中重新导入与 sub2 相同的发票 -> 必须命中疑似重复
        let mut dup_sub2 = sample_invoice("示例科技", 20_000);
        dup_sub2.invoice_number = Some("26110000000000000002".to_string());
        dup_sub2.business_fingerprint = compute_business_fingerprint(&dup_sub2);
        assert!(find_historical_duplicate(&ledger, &dup_sub2).is_some());

        // 票夹中重新导入与 other_confirmed 相同的发票 -> 也必须命中疑似重复
        let mut dup_other = sample_invoice("示例酒店", 30_000);
        dup_other.invoice_number = Some("26110000000000000003".to_string());
        dup_other.business_fingerprint = compute_business_fingerprint(&dup_other);
        assert!(find_historical_duplicate(&ledger, &dup_other).is_some());
    }
}
