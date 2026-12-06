use serde_json::{Value, json};

use crate::agui::CardType;

fn format_cents_yuan(cents: i64) -> String {
    let sign = if cents < 0 { "-" } else { "" };
    let abs = cents.unsigned_abs();
    format!("{sign}{}.{:02}", abs / 100, abs % 100)
}

fn parse_yuan_value_to_cents(val: &Value) -> Option<i64> {
    if let Some(s) = val.as_str() {
        let cleaned = s
            .trim()
            .trim_start_matches('¥')
            .trim_start_matches('￥')
            .replace(',', "");
        let (neg, body) = cleaned
            .strip_prefix('-')
            .map_or((false, cleaned.as_str()), |b| (true, b));
        let mut parts = body.split('.');
        let whole: i64 = parts.next()?.parse().ok()?;
        let frac = match parts.next() {
            None | Some("") => 0,
            Some(f) if f.len() == 1 => f.parse::<i64>().ok()? * 10,
            Some(f) => f[..2].parse::<i64>().ok()?,
        };
        let cents = whole.checked_mul(100)?.checked_add(frac)?;
        return Some(if neg { -cents } else { cents });
    }
    if let Some(n) = val.as_i64() {
        return n.checked_mul(100);
    }
    if let Some(f) = val.as_f64() {
        let s = format!("{f:.2}");
        return parse_yuan_value_to_cents(&Value::String(s));
    }
    None
}

fn extract_item_cents(obj: &serde_json::Map<String, Value>) -> Option<i64> {
    for key in ["amountCents", "amount_cents"] {
        if let Some(c) = obj.get(key).and_then(Value::as_i64) {
            return Some(c);
        }
    }
    for key in ["amountYuan", "amount_yuan", "amount"] {
        if let Some(v) = obj.get(key)
            && let Some(c) = parse_yuan_value_to_cents(v)
        {
            return Some(c);
        }
    }
    None
}

fn build_item_title(obj: &serde_json::Map<String, Value>, idx: usize) -> String {
    for key in ["title", "summary", "label", "name"] {
        if let Some(s) = obj.get(key).and_then(Value::as_str).map(str::trim)
            && !s.is_empty()
        {
            return s.to_string();
        }
    }
    let parts: Vec<&str> = [
        "serviceDate",
        "service_date",
        "date",
        "vendor",
        "seller_name",
        "description",
    ]
    .iter()
    .filter_map(|k| obj.get(*k).and_then(Value::as_str).map(str::trim))
    .filter(|s| !s.is_empty())
    .collect();
    if parts.is_empty() {
        format!("报销票据 #{}", idx + 1)
    } else {
        parts.join(" · ")
    }
}

fn sum_packet_cents(obj: &serde_json::Map<String, Value>) -> i64 {
    let mut sum = 0i64;
    if let Some(arr) = obj
        .get("items")
        .or_else(|| obj.get("invoices"))
        .and_then(Value::as_array)
    {
        for m in arr.iter().filter_map(Value::as_object) {
            sum = sum.saturating_add(extract_item_cents(m).unwrap_or(0));
        }
    }
    if sum == 0
        && let Some(fs) = obj.get("fields").and_then(Value::as_array)
    {
        for f in fs.iter().filter(|f| f["widgetType"] == "fieldList") {
            for cell in f["value"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Value::as_array)
                .flatten()
            {
                if matches!(cell["type"].as_str(), Some("amount" | "number")) {
                    sum =
                        sum.saturating_add(parse_yuan_value_to_cents(&cell["value"]).unwrap_or(0));
                }
            }
        }
    }
    if sum > 0 {
        sum
    } else {
        obj.get("totalYuan")
            .or_else(|| obj.get("total_yuan"))
            .and_then(parse_yuan_value_to_cents)
            .unwrap_or(0)
    }
}

fn normalize_approval_packets(packets: &[Value]) -> (Vec<Value>, i64) {
    let mut grand_cents = 0i64;
    let out = packets
        .iter()
        .enumerate()
        .map(|(idx, raw)| {
            let Some(mut obj) = raw.as_object().cloned() else {
                return raw.clone();
            };
            let c = sum_packet_cents(&obj);
            grand_cents = grand_cents.saturating_add(c);
            obj.entry("label")
                .or_insert_with(|| json!(format!("审批单 #{}", idx + 1)));
            obj.insert("totalYuan".to_string(), json!(format_cents_yuan(c)));
            Value::Object(obj)
        })
        .collect();
    (out, grand_cents)
}

/// 归一化 LLM 传入的卡片 payload（兼容 `snake_case` 与 `camelCase`），并用整型分补齐合计
pub(crate) fn normalize_card_payload(card_type: CardType, payload: Value) -> Value {
    if card_type != CardType::ApprovalConfirm {
        return payload;
    }
    let Some(mut map) = payload.as_object().cloned() else {
        return payload;
    };
    if let Some(raw_packets) = map.get("packets").and_then(Value::as_array).cloned()
        && !raw_packets.is_empty()
    {
        let (packets, grand_cents) = normalize_approval_packets(&raw_packets);
        map.insert("packets".to_string(), Value::Array(packets));
        map.insert(
            "totalYuan".to_string(),
            json!(format_cents_yuan(grand_cents)),
        );
        return Value::Object(map);
    }
    let mut sum_cents: i64 = 0;
    let items_val = map
        .get("items")
        .or_else(|| map.get("invoices"))
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();

    let normalized_items: Vec<Value> = items_val
        .iter()
        .enumerate()
        .map(|(idx, raw)| {
            let Some(obj) = raw.as_object() else {
                return json!({
                    "id": format!("item_{idx}"),
                    "title": raw.as_str().unwrap_or("报销票据"),
                    "amountYuan": "0.00",
                });
            };
            let id = ["id", "invoiceId", "invoice_id"]
                .iter()
                .find_map(|k| obj.get(*k).and_then(Value::as_str).map(str::trim))
                .filter(|s| !s.is_empty())
                .map_or_else(|| format!("item_{idx}"), ToString::to_string);
            let title = build_item_title(obj, idx);
            let cents = extract_item_cents(obj).unwrap_or(0);
            sum_cents = sum_cents.saturating_add(cents);
            json!({
                "id": id,
                "title": title,
                "amountYuan": format_cents_yuan(cents),
            })
        })
        .collect();

    let total_cents = ["totalCents", "total_cents", "total_amount_cents"]
        .iter()
        .find_map(|k| map.get(*k).and_then(Value::as_i64))
        .or_else(|| {
            ["totalYuan", "total_yuan", "totalAmountYuan", "total_amount"]
                .iter()
                .find_map(|k| map.get(*k).and_then(parse_yuan_value_to_cents))
        })
        .unwrap_or(sum_cents);

    map.insert("items".to_string(), Value::Array(normalized_items));
    map.insert(
        "totalYuan".to_string(),
        Value::String(format_cents_yuan(total_cents)),
    );
    Value::Object(map)
}
