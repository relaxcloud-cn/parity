use invoice_core::model::Invoice;
use serde_json::Value;
use uuid::Uuid;

use crate::agui::CardType;

fn parse_amount_cents(val: &Value) -> Option<i64> {
    if let Some(n) = val.as_i64() {
        return Some(n * 100);
    }
    let s = val.as_str()?.trim();
    let cleaned: String = s
        .chars()
        .filter(|c| c.is_ascii_digit() || *c == '.' || *c == '-')
        .collect();
    if cleaned.is_empty() {
        return None;
    }
    let negative = cleaned.starts_with('-');
    let body = cleaned.trim_start_matches('-');
    let (whole, frac) = match body.split_once('.') {
        Some((w, f)) => (w, f),
        None => (body, ""),
    };
    let yuan: i64 = whole.parse().ok()?;
    let mut frac_chars = frac.chars();
    let d1 = frac_chars
        .next()
        .and_then(|c| c.to_digit(10))
        .map_or(0, i64::from);
    let d2 = frac_chars
        .next()
        .and_then(|c| c.to_digit(10))
        .map_or(0, i64::from);
    let cents = yuan.checked_mul(100)?.checked_add(d1 * 10 + d2)?;
    Some(if negative { -cents } else { cents })
}

fn match_invoice_for_card<'a>(
    obj: &serde_json::Map<String, Value>,
    invs: &'a [Invoice],
) -> Option<&'a Invoice> {
    let raw_id = obj
        .get("invoiceId")
        .or_else(|| obj.get("invoice_id"))
        .or_else(|| obj.get("id"))
        .and_then(Value::as_str)
        .unwrap_or_default()
        .trim();
    if let Ok(uid) = Uuid::parse_str(raw_id)
        && let Some(hit) = invs.iter().find(|i| i.id == uid)
    {
        return Some(hit);
    }
    let inv_no = obj
        .get("invoiceNumber")
        .or_else(|| obj.get("invoice_number"))
        .and_then(Value::as_str)
        .unwrap_or(raw_id)
        .trim();
    if !inv_no.is_empty()
        && let Some(hit) = invs
            .iter()
            .find(|i| i.invoice_number.as_deref() == Some(inv_no))
    {
        return Some(hit);
    }
    let amt_cents = obj
        .get("amountYuan")
        .or_else(|| obj.get("amount_yuan"))
        .and_then(parse_amount_cents);
    let vendor = obj
        .get("vendor")
        .or_else(|| obj.get("sellerName"))
        .or_else(|| obj.get("title"))
        .and_then(Value::as_str)
        .unwrap_or_default()
        .trim();
    if let Some(cents) = amt_cents {
        let same_amt: Vec<&Invoice> = invs.iter().filter(|i| i.amount_cents == cents).collect();
        if same_amt.len() == 1 {
            return same_amt.first().copied();
        }
        if !vendor.is_empty()
            && let Some(hit) = same_amt
                .iter()
                .find(|i| i.seller_name.contains(vendor) || vendor.contains(i.seller_name.as_str()))
        {
            return Some(*hit);
        }
        if let Some(first) = same_amt.first() {
            return Some(*first);
        }
    }
    None
}

/// 在 `show_card` 边界将卡片项确定性绑定到台账真实票据 UUID，避免模型自行编造 `invoiceId`
pub(crate) fn bind_card_invoice_ids(card_type: CardType, payload: &mut Value, invs: &[Invoice]) {
    let id_field = match card_type {
        CardType::ClassifyConfirm | CardType::DuplicateAlert => "invoiceId",
        CardType::ApprovalConfirm => "id",
        _ => return,
    };
    if invs.is_empty() {
        return;
    }
    let bind_one = |obj: &mut serde_json::Map<String, Value>| {
        if let Some(inv) = match_invoice_for_card(obj, invs) {
            obj.insert(id_field.to_string(), Value::String(inv.id.to_string()));
            if !obj.contains_key("projectName")
                && let Some(ref proj) = inv.project_name
            {
                obj.insert("projectName".to_string(), Value::String(proj.clone()));
            }
        }
    };
    if let Some(arr) = payload.get_mut("items").and_then(Value::as_array_mut) {
        for item in arr {
            if let Some(obj) = item.as_object_mut() {
                bind_one(obj);
            }
        }
    } else if let Some(obj) = payload.as_object_mut() {
        bind_one(obj);
    }
}
