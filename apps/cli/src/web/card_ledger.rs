use chrono::Utc;
use invoice_agent::agui::CardAction;
use invoice_core::db::LedgerEvent;
use invoice_core::model::{EntertainmentMeta, InvoiceCategory, InvoiceStatus};
use serde_json::{Value, json};
use uuid::Uuid;

use crate::web::server::ServerState;

fn parse_category(raw: &str) -> Option<InvoiceCategory> {
    match raw.trim() {
        "daily" => Some(InvoiceCategory::Daily),
        "travel" => Some(InvoiceCategory::Travel),
        "entertainment" => Some(InvoiceCategory::Entertainment),
        "needs_review" => Some(InvoiceCategory::NeedsReview),
        _ => None,
    }
}

fn collect_duplicate_ids(action: &CardAction) -> Option<(Vec<String>, Vec<String>)> {
    match action.action.as_str() {
        "resolve_duplicates_batch" => {
            let read_ids = |key: &str| -> Vec<String> {
                action
                    .payload
                    .get(key)
                    .and_then(Value::as_array)
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|v| v.as_str().map(str::trim).filter(|s| !s.is_empty()))
                            .map(str::to_string)
                            .collect()
                    })
                    .unwrap_or_default()
            };
            Some((read_ids("skipIds"), read_ids("keepIds")))
        }
        "skip_duplicate" => {
            let id = action.payload.get("invoiceId").and_then(Value::as_str)?;
            Some((vec![id.trim().to_string()], Vec::new()))
        }
        "keep_reimburse" => {
            let id = action.payload.get("invoiceId").and_then(Value::as_str)?;
            Some((Vec::new(), vec![id.trim().to_string()]))
        }
        _ => None,
    }
}

fn stamp_already_updated(action: &mut CardAction, note: &str) {
    if let Some(obj) = action.payload.as_object_mut() {
        obj.insert("ledger_already_updated".to_string(), Value::Bool(true));
        obj.insert("system_note".to_string(), Value::String(note.to_string()));
    }
}

/// 确定性批量落库重复报销卡片决策，避免 LLM 逐张重复调用 `ledger_upsert`
pub fn apply_duplicate_card_decision(state: &ServerState, action: &mut CardAction) -> bool {
    let Some((skip_ids, keep_ids)) = collect_duplicate_ids(action) else {
        return false;
    };
    let Ok(guard) = state.ledger.lock() else {
        return false;
    };
    let now = Utc::now();
    let mut updated = 0usize;
    for raw in &skip_ids {
        if let Ok(uuid) = Uuid::parse_str(raw)
            && let Ok(Some(mut inv)) = guard.get_invoice(uuid)
        {
            inv.status = InvoiceStatus::SkippedDuplicate;
            if guard.upsert_invoice(&inv, now).is_ok() {
                updated += 1;
            }
        }
    }
    for raw in &keep_ids {
        if let Ok(uuid) = Uuid::parse_str(raw)
            && let Ok(Some(mut inv)) = guard.get_invoice(uuid)
        {
            inv.status = InvoiceStatus::Confirmed;
            if guard.upsert_invoice(&inv, now).is_ok() {
                let _ = guard.append_event(&LedgerEvent {
                    id: Uuid::new_v4(),
                    entity_id: inv.id.to_string(),
                    event_type: "duplicate_override_confirmed".to_string(),
                    payload_json: json!({ "source": "duplicate_card" }).to_string(),
                    created_at: now,
                });
                updated += 1;
            }
        }
    }
    if updated > 0 {
        stamp_already_updated(
            action,
            "后端已直接完成上述重复票的状态落库与台账刷新，严禁再对这些票据重复调用 ledger_upsert；请直接推进下一步（如发射剩余待归类票据的确认卡，或简洁汇报完成）。",
        );
    }
    updated > 0
}

struct ClassifyDecision {
    invoice_id: String,
    category: Option<InvoiceCategory>,
    exclude: bool,
    project_name: Option<String>,
    adjusted_amount_cents: Option<i64>,
    note: Option<String>,
    location: Option<String>,
    purpose: Option<String>,
}

fn opt_trimmed_str(obj: &Value, key: &str) -> Option<String> {
    obj.get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

fn parse_positive_yuan_cents(raw: &str) -> Option<i64> {
    let cleaned = raw
        .trim()
        .trim_start_matches(['¥', '￥', ','])
        .replace(',', "");
    if cleaned.is_empty() || cleaned.starts_with('-') {
        return None;
    }
    let mut parts = cleaned.split('.');
    let yuan_str = parts.next()?;
    let frac_str = parts.next().unwrap_or("");
    if parts.next().is_some()
        || yuan_str.is_empty()
        || !yuan_str.chars().all(|c| c.is_ascii_digit())
    {
        return None;
    }
    if !frac_str.chars().all(|c| c.is_ascii_digit()) || frac_str.len() > 2 {
        return None;
    }
    let yuan: i64 = yuan_str.parse().ok()?;
    let frac: i64 = match frac_str.len() {
        0 => 0,
        1 => frac_str.parse::<i64>().ok()? * 10,
        _ => frac_str.parse::<i64>().ok()?,
    };
    let cents = yuan.checked_mul(100)?.checked_add(frac)?;
    (cents > 0).then_some(cents)
}

fn parse_one_classify_obj(v: &Value) -> Option<ClassifyDecision> {
    let invoice_id = opt_trimmed_str(v, "invoiceId")?;
    let raw_cat = v.get("category").and_then(Value::as_str).map(str::trim);
    let exclude =
        v.get("exclude").and_then(Value::as_bool).unwrap_or(false) || raw_cat == Some("exclude");
    let category = raw_cat.and_then(parse_category);
    if !exclude && category.is_none() {
        return None;
    }
    let adjusted_amount_cents =
        opt_trimmed_str(v, "adjustedAmountYuan").and_then(|s| parse_positive_yuan_cents(&s));
    Some(ClassifyDecision {
        invoice_id,
        category,
        exclude,
        project_name: opt_trimmed_str(v, "projectName"),
        adjusted_amount_cents,
        note: opt_trimmed_str(v, "note"),
        location: opt_trimmed_str(v, "location"),
        purpose: opt_trimmed_str(v, "purpose"),
    })
}

fn parse_classify_action_items(action: &CardAction) -> Vec<ClassifyDecision> {
    match action.action.as_str() {
        "confirm_classify_batch" => action
            .payload
            .get("items")
            .and_then(Value::as_array)
            .map(|arr| arr.iter().filter_map(parse_one_classify_obj).collect())
            .unwrap_or_default(),
        "confirm_classify" => parse_one_classify_obj(&action.payload)
            .into_iter()
            .collect(),
        _ => Vec::new(),
    }
}

/// 确定性批量落库归类确认卡片决策（单笔与批量，含不报销、核减金额、项目与用户说明）
pub fn apply_classify_card_decision(state: &ServerState, action: &mut CardAction) -> bool {
    let items = parse_classify_action_items(action);
    if items.is_empty() {
        return false;
    }
    let Ok(guard) = state.ledger.lock() else {
        return false;
    };
    let now = Utc::now();
    let mut updated = 0usize;
    let mut has_notes = false;
    for item in items {
        if item.note.is_some() {
            has_notes = true;
        }
        if let Ok(uuid) = Uuid::parse_str(&item.invoice_id)
            && let Ok(Some(mut inv)) = guard.get_invoice(uuid)
        {
            if item.exclude {
                inv.status = InvoiceStatus::SkippedDuplicate;
            } else if let Some(cat) = item.category {
                inv.category = cat;
                inv.status = InvoiceStatus::Confirmed;
                if let Some(proj) = item.project_name {
                    inv.project_name = Some(proj);
                }
                if let Some(cents) = item.adjusted_amount_cents {
                    inv.amount_cents = cents;
                }
                if cat == InvoiceCategory::Entertainment
                    && (item.location.is_some() || item.purpose.is_some())
                {
                    let mut meta = inv.entertainment_meta.unwrap_or(EntertainmentMeta {
                        client_name: None,
                        location: None,
                        purpose: None,
                        sub_type: "meal".to_string(),
                    });
                    if item.location.is_some() {
                        meta.location = item.location;
                    }
                    if item.purpose.is_some() {
                        meta.purpose = item.purpose;
                    }
                    inv.entertainment_meta = Some(meta);
                }
            }
            if let Some(note) = item.note
                && !inv.description.contains(&note)
            {
                inv.description = if inv.description.trim().is_empty() {
                    note
                } else {
                    format!("{}（{}）", inv.description.trim(), note)
                };
            }
            if guard.upsert_invoice(&inv, now).is_ok() {
                updated += 1;
            }
        }
    }
    if updated > 0 {
        let guidance = if has_notes {
            "后端已直接完成上述票据的分类、不报销排除、金额核减与备注落库，严禁再对这些票据重复调用 ledger_upsert；请务必阅读 payload 中的用户补充说明（note），若有新的报销规则或长期习惯澄清可按需保存记忆并简洁回应。"
        } else {
            "后端已直接完成上述票据的分类、不报销排除与确认入账，严禁再对这些票据重复调用 ledger_upsert；如所有票据均已处理完毕，请直接简洁汇报完成。"
        };
        stamp_already_updated(action, guidance);
    }
    updated > 0
}
