use std::collections::HashMap;

use chrono::Utc;
use invoice_core::fingerprint::format_yuan_cents;
use invoice_core::fx::parse_decimal_scaled;
use invoice_core::model::{Invoice, InvoiceCategory};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

/// 从飞书历史审批 `form` JSON 中提取的结构化摘要
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedFeishuFormSummary {
    pub amount_cents: i64,
    pub summary: String,
    pub invoice_number: Option<String>,
}

/// 审批提交前模板预览字段（供前端展示与微调）
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApprovalPreviewField {
    pub id: String,
    pub name: String,
    pub widget_type: String,
    pub value: Value,
    pub editable: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub options: Vec<String>,
    #[serde(default, skip_serializing_if = "HashMap::is_empty")]
    pub child_options: HashMap<String, Vec<String>>,
}

fn value_to_cents(val: &Value) -> Option<i64> {
    let raw = match val {
        Value::String(s) => s.trim().to_string(),
        Value::Number(n) => n.to_string(),
        _ => return None,
    };
    if raw.is_empty() {
        return None;
    }
    parse_decimal_scaled(&raw, 2).ok()
}

fn extract_20_digit_invoice_no(text: &str) -> Option<String> {
    let bytes = text.as_bytes();
    let mut i = 0;
    while i + 20 <= bytes.len() {
        if bytes[i] == b'2' && bytes[i..i + 20].iter().all(u8::is_ascii_digit) {
            let prev_ok = i == 0 || !bytes[i - 1].is_ascii_digit();
            let next_ok = i + 20 == bytes.len() || !bytes[i + 20].is_ascii_digit();
            if prev_ok && next_ok {
                return std::str::from_utf8(&bytes[i..i + 20])
                    .ok()
                    .map(ToString::to_string);
            }
        }
        i += 1;
    }
    None
}

/// 解析飞书 `instances/uat_get` 返回的 `form` JSON，提取整型金额、可读摘要与可能包含的发票号
pub fn parse_feishu_form_summary(form_json: &str) -> ParsedFeishuFormSummary {
    let Ok(widgets) = serde_json::from_str::<Vec<Value>>(form_json) else {
        return ParsedFeishuFormSummary {
            amount_cents: 0,
            summary: String::new(),
            invoice_number: None,
        };
    };

    let mut formula_cents: Option<i64> = None;
    let mut amount_cents_sum: i64 = 0;
    let mut parts: Vec<String> = Vec::new();
    let mut row_count = 0usize;

    for w in &widgets {
        let wtype = w.get("type").and_then(Value::as_str).unwrap_or_default();
        let val = w.get("value").unwrap_or(&Value::Null);
        match wtype {
            "formula" => {
                if let Some(c) = value_to_cents(val)
                    && c > 0
                {
                    formula_cents = Some(c);
                }
            }
            "amount" | "number" => {
                if let Some(c) = value_to_cents(val) {
                    amount_cents_sum = amount_cents_sum.saturating_add(c);
                }
            }
            "radioV2" | "input" | "textarea" => {
                if let Some(s) = val.as_str().map(str::trim).filter(|s| !s.is_empty()) {
                    parts.push(s.to_string());
                }
            }
            "fieldList" => {
                if let Some(rows) = val.as_array() {
                    row_count = rows.len();
                    for row in rows {
                        if let Some(cells) = row.as_array() {
                            for cell in cells {
                                let ct = cell.get("type").and_then(Value::as_str).unwrap_or("");
                                if matches!(ct, "amount" | "number")
                                    && let Some(c) = cell.get("value").and_then(value_to_cents)
                                {
                                    amount_cents_sum = amount_cents_sum.saturating_add(c);
                                }
                            }
                        }
                    }
                }
            }
            _ => {}
        }
    }

    if row_count > 0 {
        parts.push(format!("共 {row_count} 笔明细"));
    }
    let summary = parts.join(" · ");
    let invoice_number =
        extract_20_digit_invoice_no(&summary).or_else(|| extract_20_digit_invoice_no(form_json));

    ParsedFeishuFormSummary {
        amount_cents: formula_cents.unwrap_or(amount_cents_sum),
        summary,
        invoice_number,
    }
}

fn push_unique(list: &mut Vec<String>, val: &str) {
    let trimmed = val.trim();
    if !trimmed.is_empty() && !list.iter().any(|s| s == trimmed) {
        list.push(trimmed.to_string());
    }
}

/// 当应用态审批模板定义接口无权限时，聚合最近多条历史实例中出现过的真实枚举值注入 `option`
pub fn merge_historical_schema_options(forms: &[String]) -> Option<String> {
    let mut base: Vec<Value> = serde_json::from_str(forms.first()?).ok()?;
    let (mut top_opts, mut child_opts): (
        HashMap<String, Vec<String>>,
        HashMap<String, Vec<String>>,
    ) = (HashMap::new(), HashMap::new());
    for widgets in forms
        .iter()
        .filter_map(|r| serde_json::from_str::<Vec<Value>>(r).ok())
    {
        for w in &widgets {
            let id = w["id"].as_str().unwrap_or_default();
            match w["type"].as_str().unwrap_or_default() {
                "radioV2" => {
                    if let Some(v) = w["value"].as_str() {
                        push_unique(top_opts.entry(id.to_string()).or_default(), v);
                    }
                }
                "fieldList" => {
                    for cell in w["value"]
                        .as_array()
                        .into_iter()
                        .flatten()
                        .filter_map(Value::as_array)
                        .flatten()
                    {
                        if matches!(cell["type"].as_str(), Some("radioV2" | "input"))
                            && let Some(v) =
                                cell["value"].as_str().filter(|s| s.chars().count() <= 24)
                        {
                            let cid = cell["id"].as_str().unwrap_or_default().to_string();
                            push_unique(child_opts.entry(cid).or_default(), v);
                        }
                    }
                }
                _ => {}
            }
        }
    }
    for w in &mut base {
        let id = w["id"].as_str().unwrap_or_default().to_string();
        if w["type"] == "radioV2"
            && let Some(opts) = top_opts.get(&id)
        {
            w["option"] = json!(opts);
        } else if w["type"] == "fieldList"
            && let Some(row) = w["value"]
                .as_array_mut()
                .and_then(|r| r.first_mut())
                .and_then(Value::as_array_mut)
        {
            for cell in row {
                let cid = cell["id"].as_str().unwrap_or_default().to_string();
                if let Some(opts) = child_opts.get(&cid) {
                    cell["option"] = json!(opts);
                }
            }
        }
    }
    serde_json::to_string(&base).ok()
}

fn match_option_by_keywords(options: &[String], keywords: &[&str], fallback: &str) -> String {
    for kw in keywords {
        if let Some(hit) = options.iter().find(|opt| opt.contains(kw)) {
            return hit.clone();
        }
    }
    if options.is_empty() {
        fallback.to_string()
    } else {
        options
            .iter()
            .find(|opt| opt.contains("其他"))
            .cloned()
            .unwrap_or_else(|| fallback.to_string())
    }
}

fn infer_expense_subject(inv: &Invoice, options: &[String]) -> String {
    let text = format!("{} {}", inv.seller_name, inv.description).to_lowercase();
    let is_transport = [
        "滴滴",
        "打车",
        "网约车",
        "出租",
        "铁路",
        "高铁",
        "火车",
        "客票",
        "航空",
        "机票",
        "地铁",
        "高速",
        "停车",
        "通行费",
        "uber",
        "grab",
        "taxi",
    ]
    .iter()
    .any(|k| text.contains(k));
    if is_transport {
        return match_option_by_keywords(options, &["交通", "出行", "差旅"], "交通费");
    }
    let is_dining = ["餐", "饭", "美食", "咖啡", "茶饮", "外卖", "酒楼", "招待"]
        .iter()
        .any(|k| text.contains(k))
        || inv.category == InvoiceCategory::Entertainment;
    if is_dining {
        return match_option_by_keywords(options, &["餐", "招待"], "餐费");
    }
    let is_lodging = ["酒店", "宾馆", "旅馆", "民宿", "住宿", "hotel"]
        .iter()
        .any(|k| text.contains(k));
    if is_lodging {
        return match_option_by_keywords(options, &["宿", "酒店", "差旅"], "住宿费");
    }
    match_option_by_keywords(options, &["其他", "办公", "软件"], "其他")
}

fn fill_field_list_rows(
    template_widget: &Value,
    invoices: &[Invoice],
) -> (Value, HashMap<String, Vec<String>>) {
    let sample_cells = template_widget
        .get("children")
        .and_then(Value::as_array)
        .or_else(|| {
            template_widget
                .get("value")
                .and_then(Value::as_array)
                .and_then(|rows| rows.first())
                .and_then(Value::as_array)
        })
        .cloned()
        .unwrap_or_default();

    let mut child_options: HashMap<String, Vec<String>> = HashMap::new();
    for cell in &sample_cells {
        if let Some(id) = cell.get("id").and_then(Value::as_str) {
            let opts = extract_widget_options(cell);
            if !opts.is_empty() {
                child_options.insert(id.to_string(), opts);
            }
        }
    }

    let rows: Vec<Value> = invoices
        .iter()
        .map(|inv| {
            let date = inv.effective_date().map_or_else(
                || Utc::now().format("%Y-%m-%d").to_string(),
                |d| d.to_string(),
            );
            let amount_yuan = format_yuan_cents(inv.amount_cents);
            let cells: Vec<Value> = sample_cells
                .iter()
                .filter_map(|cell| {
                    let id = cell.get("id").and_then(Value::as_str)?;
                    let name = cell.get("name").and_then(Value::as_str).unwrap_or("");
                    let ctype = cell.get("type").and_then(Value::as_str).unwrap_or("input");
                    let opts: &[String] = child_options.get(id).map_or(&[], Vec::as_slice);
                    let value = match ctype {
                        "amount" | "number" => json!(amount_yuan),
                        "date" => json!(date),
                        _ if name.contains("客户") || name.contains("项目") => {
                            let proj = inv.project_name.as_deref().map_or("", str::trim);
                            json!(if proj.is_empty() { "无" } else { proj })
                        }
                        _ if name.contains("类型") => json!(infer_expense_subject(inv, opts)),
                        _ => json!(inv.description),
                    };
                    Some(json!({ "id": id, "name": name, "type": ctype, "value": value }))
                })
                .collect();
            Value::Array(cells)
        })
        .collect();

    (Value::Array(rows), child_options)
}

fn extract_widget_options(w: &Value) -> Vec<String> {
    let mut out = Vec::new();
    let Some(arr) = w
        .get("option")
        .or_else(|| w.get("options"))
        .and_then(Value::as_array)
    else {
        return out;
    };
    for item in arr {
        let text = item
            .as_str()
            .or_else(|| item.get("text").and_then(Value::as_str))
            .or_else(|| item.get("label").and_then(Value::as_str))
            .or_else(|| item.get("value").and_then(Value::as_str))
            .map(str::trim)
            .filter(|s| !s.is_empty());
        if let Some(t) = text
            && !out.iter().any(|existing| existing == t)
        {
            out.push(t.to_string());
        }
    }
    out
}

fn infer_radio_value(
    name: &str,
    default_val: &str,
    options: &[String],
    invoices: &[Invoice],
) -> String {
    if name.contains("报销类型") && !invoices.is_empty() {
        let subjects: Vec<String> = invoices
            .iter()
            .map(|inv| infer_expense_subject(inv, options))
            .collect();
        if let Some(first) = subjects.first()
            && subjects.iter().all(|s| s == first)
        {
            return first.clone();
        }
    }
    if !default_val.is_empty() {
        return default_val.to_string();
    }
    options.first().cloned().unwrap_or_default()
}

/// 生成结合真实飞书审批模板的预览字段列表（供前端审批预览弹窗展示与微调）
pub fn build_approval_preview_fields(
    schema_form_json: Option<&str>,
    invoices: &[Invoice],
    file_codes: &[String],
) -> Vec<ApprovalPreviewField> {
    let total_cents: i64 = invoices.iter().map(|i| i.amount_cents).sum();
    let total_yuan = format_yuan_cents(total_cents);
    let today = Utc::now().format("%Y-%m-%d").to_string();
    let summary = format_batch_summary(invoices, &total_yuan);

    if let Some(raw) = schema_form_json
        && let Ok(widgets) = serde_json::from_str::<Vec<Value>>(raw)
    {
        let mut fields = Vec::new();
        for w in &widgets {
            let id = w.get("id").and_then(Value::as_str).unwrap_or_default();
            let name = w.get("name").and_then(Value::as_str).unwrap_or(id);
            let wtype = w.get("type").and_then(Value::as_str).unwrap_or_default();
            if id.is_empty() || wtype.is_empty() {
                continue;
            }
            let mut options = Vec::new();
            let mut child_options = HashMap::new();
            let (value, editable) = match wtype {
                "formula" => (json!(total_yuan), false),
                "amount" | "number" => (json!(total_yuan), true),
                "radioV2" => {
                    options = extract_widget_options(w);
                    let default_str = w.get("value").and_then(Value::as_str).unwrap_or("");
                    let chosen = infer_radio_value(name, default_str, &options, invoices);
                    if !chosen.is_empty()
                        && !options.is_empty()
                        && !options.iter().any(|o| o == &chosen)
                    {
                        options.insert(0, chosen.clone());
                    }
                    (json!(chosen), true)
                }
                "textarea" => (json!(summary), true),
                "input" => (
                    json!(format!(
                        "报销申请（共 {} 笔，合计 ¥{total_yuan}）",
                        invoices.len()
                    )),
                    true,
                ),
                "date" => (json!(today), true),
                "fieldList" => {
                    let (rows, c_opts) = fill_field_list_rows(w, invoices);
                    child_options = c_opts;
                    (rows, true)
                }
                "attachmentV2" => (json!(file_codes), false),
                _ => continue,
            };
            fields.push(ApprovalPreviewField {
                id: id.to_string(),
                name: name.to_string(),
                widget_type: wtype.to_string(),
                value,
                editable,
                options,
                child_options,
            });
        }
        if !fields.is_empty() {
            return fields;
        }
    }

    vec![ApprovalPreviewField {
        id: "summary".to_string(),
        name: "报销明细".to_string(),
        widget_type: "textarea".to_string(),
        value: json!(summary),
        editable: true,
        options: Vec::new(),
        child_options: HashMap::new(),
    }]
}

/// 根据飞书审批模板控件结构自动映射批次票据字段（全整型分汇总，零浮点误差）
pub fn build_auto_form_json(
    schema_form_json: Option<&str>,
    invoices: &[Invoice],
    file_codes: &[String],
) -> String {
    let fields = build_approval_preview_fields(schema_form_json, invoices, file_codes);
    let submit_widgets: Vec<Value> = fields
        .into_iter()
        .filter(|f| {
            f.widget_type != "formula"
                && (f.widget_type != "attachmentV2" || !file_codes.is_empty())
        })
        .map(|f| json!({ "id": f.id, "type": f.widget_type, "value": f.value }))
        .collect();
    serde_json::to_string(&submit_widgets).unwrap_or_else(|_| "[]".to_string())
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
