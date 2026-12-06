use chrono::Utc;
use invoice_core::fingerprint::format_yuan_cents;
use invoice_core::model::Invoice;
use serde_json::{Value, json};

/// 根据飞书审批模板控件结构自动映射批次票据字段（全整型分汇总，零浮点误差）
pub fn build_auto_form_json(
    schema_form_json: Option<&str>,
    invoices: &[Invoice],
    file_codes: &[String],
) -> String {
    let total_cents: i64 = invoices.iter().map(|i| i.amount_cents).sum();
    let total_yuan = format_yuan_cents(total_cents);
    let today = Utc::now().format("%Y-%m-%d").to_string();
    let summary = format_batch_summary(invoices, &total_yuan);

    if let Some(raw) = schema_form_json
        && let Ok(widgets) = serde_json::from_str::<Vec<Value>>(raw)
    {
        let mut filled = Vec::new();
        for w in widgets {
            let id = w.get("id").and_then(Value::as_str).unwrap_or_default();
            let wtype = w.get("type").and_then(Value::as_str).unwrap_or_default();
            if id.is_empty() || wtype.is_empty() {
                continue;
            }
            let value = match wtype {
                "amount" | "number" => json!(total_yuan),
                "textarea" => json!(summary),
                "input" => json!(format!(
                    "报销申请（共 {} 笔，合计 ¥{total_yuan}）",
                    invoices.len()
                )),
                "date" => json!(today),
                "attachmentV2" if !file_codes.is_empty() => json!(file_codes),
                _ => continue,
            };
            filled.push(json!({ "id": id, "type": wtype, "value": value }));
        }
        if !filled.is_empty() {
            return serde_json::to_string(&filled).unwrap_or_else(|_| "[]".to_string());
        }
    }

    serde_json::to_string(&json!([{
        "name": "报销明细",
        "type": "textarea",
        "value": summary,
    }]))
    .unwrap_or_else(|_| "[]".to_string())
}

fn format_batch_summary(invoices: &[Invoice], total_yuan: &str) -> String {
    let mut lines = Vec::with_capacity(invoices.len() + 1);
    for (idx, inv) in invoices.iter().enumerate() {
        let date = inv
            .effective_date()
            .map_or_else(|| "-".to_string(), |d| d.to_string());
        let proj = inv
            .project_name
            .as_deref()
            .map_or_else(String::new, |p| format!(" [{p}]"));
        let num = inv
            .invoice_number
            .as_deref()
            .map_or_else(String::new, |n| format!(" 票号:{n}"));
        lines.push(format!(
            "{}. [{}]{proj} {date} {} · {} · ¥{}{num}",
            idx + 1,
            inv.category.display_zh(),
            inv.seller_name,
            inv.description,
            format_yuan_cents(inv.amount_cents),
        ));
    }
    lines.push(format!("合计：{} 笔，¥{total_yuan} 元", invoices.len()));
    lines.join("\n")
}
