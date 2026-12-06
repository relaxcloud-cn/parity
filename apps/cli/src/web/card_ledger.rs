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

type ClassifyItem = (String, InvoiceCategory, Option<String>, Option<String>);

fn parse_classify_action_items(action: &CardAction) -> Vec<ClassifyItem> {
    match action.action.as_str() {
        "confirm_classify_batch" => action
            .payload
            .get("items")
            .and_then(Value::as_array)
            .map(|arr| {
                arr.iter()
                    .filter_map(|v| {
                        let id = v.get("invoiceId").and_then(Value::as_str)?.trim();
                        let cat = parse_category(v.get("category").and_then(Value::as_str)?)?;
                        Some((id.to_string(), cat, None, None))
                    })
                    .collect()
            })
            .unwrap_or_default(),
        "confirm_classify" => {
            let opt_str = |k: &str| {
                action
                    .payload
                    .get(k)
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(str::to_string)
            };
            let (Some(id), Some(cat)) = (
                opt_str("invoiceId"),
                action
                    .payload
                    .get("category")
                    .and_then(Value::as_str)
                    .and_then(parse_category),
            ) else {
                return Vec::new();
            };
            vec![(id, cat, opt_str("location"), opt_str("purpose"))]
        }
        _ => Vec::new(),
    }
}

/// 确定性批量落库归类确认卡片决策（单笔与批量），省去 LLM 逐笔改账本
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
    for (raw_id, cat, loc, purpose) in items {
        if let Ok(uuid) = Uuid::parse_str(&raw_id)
            && let Ok(Some(mut inv)) = guard.get_invoice(uuid)
        {
            inv.category = cat;
            inv.status = InvoiceStatus::Confirmed;
            if cat == InvoiceCategory::Entertainment && (loc.is_some() || purpose.is_some()) {
                let mut meta = inv.entertainment_meta.unwrap_or(EntertainmentMeta {
                    client_name: None,
                    location: None,
                    purpose: None,
                    sub_type: "meal".to_string(),
                });
                if loc.is_some() {
                    meta.location = loc;
                }
                if purpose.is_some() {
                    meta.purpose = purpose;
                }
                inv.entertainment_meta = Some(meta);
            }
            if guard.upsert_invoice(&inv, now).is_ok() {
                updated += 1;
            }
        }
    }
    if updated > 0 {
        stamp_already_updated(
            action,
            "后端已直接完成上述票据的分类与确认入账，严禁再对这些票据重复调用 ledger_upsert；如所有票据均已处理完毕，请直接简洁汇报完成或按需生成贴票单。",
        );
    }
    updated > 0
}
