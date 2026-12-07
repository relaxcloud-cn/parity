use std::collections::HashMap;

use serde_json::{Number, Value, json};

use crate::auth::FeishuAuth;
use crate::error::FeishuError;

pub(crate) fn approval_file_upload_url(base_url: &str) -> String {
    let trimmed = base_url.trim_end_matches('/');
    if trimmed == "https://open.feishu.cn" {
        "https://www.feishu.cn/approval/openapi/v2/file/upload".to_string()
    } else if trimmed == "https://open.larksuite.com" {
        "https://www.larksuite.com/approval/openapi/v2/file/upload".to_string()
    } else {
        format!("{trimmed}/approval/openapi/v2/file/upload")
    }
}

/// 调用飞书官方接口撤回审批实例（`POST /open-apis/approval/v4/instances/cancel`）
pub async fn cancel_feishu_approval_instance(
    auth: &FeishuAuth,
    approval_code: &str,
    instance_code: &str,
    user_open_id: &str,
) -> Result<(), FeishuError> {
    let token = auth.tenant_access_token().await?;
    let url = format!(
        "{}/open-apis/approval/v4/instances/cancel?user_id_type=open_id",
        auth.base_url()
    );
    let resp: Value = auth
        .http()
        .post(url)
        .bearer_auth(&token)
        .json(&json!({
            "approval_code": approval_code,
            "instance_code": instance_code,
            "user_id": user_open_id,
        }))
        .send()
        .await?
        .json()
        .await?;
    let code = resp.get("code").and_then(Value::as_i64).unwrap_or(-1);
    if code != 0 {
        let msg = resp
            .get("msg")
            .and_then(Value::as_str)
            .unwrap_or("cancel approval failed")
            .to_string();
        return Err(FeishuError::Api { code, msg });
    }
    Ok(())
}

/// 构建 `widget_id -> (option_text -> option_value_key)` 映射表（覆盖顶层与 `fieldList` 子列）
fn collect_option_key_maps(schema_widgets: &[Value]) -> HashMap<String, HashMap<String, String>> {
    let mut maps: HashMap<String, HashMap<String, String>> = HashMap::new();
    for w in schema_widgets {
        insert_widget_option_map(w, &mut maps);
        if let Some(children) = w.get("children").and_then(Value::as_array) {
            for child in children {
                insert_widget_option_map(child, &mut maps);
            }
        }
    }
    maps
}

fn insert_widget_option_map(w: &Value, maps: &mut HashMap<String, HashMap<String, String>>) {
    let Some(id) = w
        .get("id")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
    else {
        return;
    };
    let Some(arr) = w
        .get("option")
        .or_else(|| w.get("options"))
        .and_then(Value::as_array)
    else {
        return;
    };
    let mut text_to_val = HashMap::new();
    for opt in arr {
        let Some(val_key) = opt
            .get("value")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            continue;
        };
        if let Some(text) = opt
            .get("text")
            .or_else(|| opt.get("label"))
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            text_to_val.insert(text.to_string(), val_key.to_string());
        }
        text_to_val.insert(val_key.to_string(), val_key.to_string());
    }
    if !text_to_val.is_empty() {
        maps.insert(id.to_string(), text_to_val);
    }
}

fn normalize_date_rfc3339(raw: &str) -> String {
    let s = raw.trim();
    if s.contains('T') {
        return s.to_string();
    }
    if s.len() == 10 && s.as_bytes()[4] == b'-' && s.as_bytes()[7] == b'-' {
        return format!("{s}T00:00:00+08:00");
    }
    s.to_string()
}

fn parse_json_number(val: &Value) -> Option<Value> {
    if val.is_number() {
        return Some(val.clone());
    }
    let raw = val
        .as_str()?
        .trim()
        .trim_start_matches(['¥', '￥'])
        .replace(',', "");
    let n: f64 = raw.parse().ok()?;
    Number::from_f64(n).map(Value::Number)
}

fn normalize_attachment_widget(widget: &mut Value, file_codes: &[String]) {
    if file_codes.is_empty() {
        return;
    }
    let needs_codes = widget
        .get("value")
        .and_then(Value::as_array)
        .is_none_or(|arr| {
            arr.is_empty()
                || arr.iter().any(|v| {
                    v.as_str()
                        .is_some_and(|s| s.contains('.') || s.contains('/') || s.contains('\\'))
                })
        });
    if needs_codes {
        widget["value"] = Value::Array(
            file_codes
                .iter()
                .map(|c| Value::String(c.clone()))
                .collect(),
        );
    }
}

fn translate_widget_value(
    widget: &mut Value,
    maps: &HashMap<String, HashMap<String, String>>,
    file_codes: &[String],
) {
    let id = widget
        .get("id")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string();
    let wtype = widget
        .get("type")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string();

    match wtype.as_str() {
        "radioV2" => {
            if let Some(map) = maps.get(&id)
                && let Some(raw) = widget.get("value").and_then(Value::as_str)
                && let Some(mapped) = map.get(raw.trim())
            {
                widget["value"] = Value::String(mapped.clone());
            }
        }
        "checkboxV2" => {
            if let Some(map) = maps.get(&id)
                && let Some(arr) = widget.get("value").and_then(Value::as_array)
            {
                let next: Vec<Value> = arr
                    .iter()
                    .map(|item| {
                        item.as_str()
                            .and_then(|s| map.get(s.trim()))
                            .map_or_else(|| item.clone(), |k| Value::String(k.clone()))
                    })
                    .collect();
                widget["value"] = Value::Array(next);
            }
        }
        "date" => {
            if let Some(raw) = widget.get("value").and_then(Value::as_str) {
                widget["value"] = Value::String(normalize_date_rfc3339(raw));
            }
        }
        "amount" => {
            if let Some(num) = widget.get("value").and_then(parse_json_number) {
                widget["value"] = num;
            }
            if widget
                .get("currency")
                .and_then(Value::as_str)
                .is_none_or(|c| c.trim().is_empty())
            {
                widget["currency"] = Value::String("CNY".to_string());
            }
        }
        "number" | "formula" => {
            if let Some(num) = widget.get("value").and_then(parse_json_number) {
                widget["value"] = num;
            }
        }
        "fieldList" => {
            if let Some(rows) = widget.get_mut("value").and_then(Value::as_array_mut) {
                for row in rows {
                    if let Some(cells) = row.as_array_mut() {
                        for cell in cells {
                            translate_widget_value(cell, maps, file_codes);
                        }
                    }
                }
            }
        }
        "attachmentV2" => normalize_attachment_widget(widget, file_codes),
        _ => {}
    }
}

/// 在调用飞书 `POST /open-apis/approval/v4/instances` 前，按真实审批模板与飞书官方控件规范：
/// 1) 将 `radioV2` / `checkboxV2` 展示文本翻译为内部 option `value` key；
/// 2) 将 `date` 从 `YYYY-MM-DD` 规范为 RFC3339（`YYYY-MM-DDT00:00:00+08:00`）；
/// 3) 将 `amount` / `number` / `formula` 字符串金额转为 JSON 数值，并为 `amount` 补默认币种 `CNY`；
/// 4) 为 `attachmentV2` 注入上传后的真实飞书 `file_codes`。
#[must_use]
pub fn normalize_form_for_feishu_submit(
    form_json: &str,
    schema_form_json: Option<&str>,
    file_codes: &[String],
) -> String {
    let Ok(mut widgets) = serde_json::from_str::<Vec<Value>>(form_json) else {
        return form_json.to_string();
    };
    let schema_widgets = schema_form_json
        .and_then(|s| serde_json::from_str::<Vec<Value>>(s).ok())
        .unwrap_or_default();
    let maps = collect_option_key_maps(&schema_widgets);

    for widget in &mut widgets {
        translate_widget_value(widget, &maps, file_codes);
    }

    // 若前端提交的 form 中未包含 attachmentV2，按模板定义自动补齐并注入已上传的真实 file_codes
    if !file_codes.is_empty()
        && !widgets
            .iter()
            .any(|w| w.get("type").and_then(Value::as_str) == Some("attachmentV2"))
        && let Some(att_id) = schema_widgets.iter().find_map(|w| {
            (w.get("type").and_then(Value::as_str) == Some("attachmentV2"))
                .then(|| w.get("id").and_then(Value::as_str))
                .flatten()
        })
    {
        widgets.push(serde_json::json!({
            "id": att_id,
            "type": "attachmentV2",
            "value": file_codes,
        }));
    }

    serde_json::to_string(&widgets).unwrap_or_else(|_| form_json.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn normalizes_radio_keys_dates_amounts_formula_and_attachments() {
        let schema = json!([
            {
                "id": "widget17929817683310001",
                "type": "radioV2",
                "option": [
                    { "value": "mvon1uob-bbgxrx1esww-0", "text": "M01" },
                    { "value": "mvon1uob-sstupc8kyt-0", "text": "智能体" }
                ]
            },
            {
                "id": "detail_list",
                "type": "fieldList",
                "children": [
                    {
                        "id": "sub_type",
                        "type": "radioV2",
                        "option": [{ "value": "opt-ai-1", "text": "AI" }]
                    }
                ]
            }
        ])
        .to_string();

        let form = json!([
            { "id": "widget17929817683310001", "type": "radioV2", "value": "智能体" },
            {
                "id": "detail_list",
                "type": "fieldList",
                "value": [[
                    { "id": "sub_type", "type": "radioV2", "value": "AI" },
                    { "id": "date_1", "type": "date", "value": "2026-12-05" },
                    { "id": "amt_1", "type": "amount", "value": "133.37" }
                ]]
            },
            { "id": "sum_1", "type": "formula", "value": "133.37" },
            { "id": "att_1", "type": "attachmentV2", "value": ["invoice.pdf"] }
        ])
        .to_string();

        let normalized =
            normalize_form_for_feishu_submit(&form, Some(&schema), &["D93653C3-code".to_string()]);
        let parsed: Vec<Value> = serde_json::from_str(&normalized).unwrap();
        assert_eq!(parsed[0]["value"], "mvon1uob-sstupc8kyt-0");
        assert_eq!(parsed[1]["value"][0][0]["value"], "opt-ai-1");
        assert_eq!(
            parsed[1]["value"][0][1]["value"],
            "2026-12-05T00:00:00+08:00"
        );
        assert_eq!(parsed[1]["value"][0][2]["value"], json!(133.37));
        assert_eq!(parsed[1]["value"][0][2]["currency"], "CNY");
        assert_eq!(parsed[2]["value"], json!(133.37));
        assert_eq!(parsed[3]["value"], json!(["D93653C3-code"]));
    }
}
