use std::time::Duration;

use async_trait::async_trait;
use chrono::Utc;
use reqwest::Client;
use serde_json::{Value, json};

use crate::error::AgentError;
use crate::tool::{AgentTool, ToolContext, ToolOutcome, ToolPermission, ToolSpec};

const SPECIAL_STATION_CITIES: &[(&str, &str)] = &[
    ("虹桥", "上海"),
    ("上海虹桥", "上海"),
    ("松江南", "上海"),
    ("金山北", "上海"),
    ("清河", "北京"),
    ("亦庄", "北京"),
    ("昌平北", "北京"),
    ("大兴机场", "北京"),
    ("北京丰台", "北京"),
    ("北京朝阳", "北京"),
    ("于家堡", "天津"),
    ("滨海", "天津"),
    ("滨海西", "天津"),
    ("滨海北", "天津"),
    ("宝坻", "天津"),
    ("武清", "天津"),
    ("虎门", "东莞"),
    ("光明城", "深圳"),
    ("深圳坪山", "深圳"),
    ("坪山", "深圳"),
    ("福田", "深圳"),
    ("新塘", "广州"),
    ("庆盛", "广州"),
    ("广州白云", "广州"),
    ("余杭", "杭州"),
    ("临平南", "杭州"),
    ("萧山机场", "杭州"),
    ("昆山南", "苏州"),
    ("阳澄湖", "苏州"),
    ("苏州园区", "苏州"),
    ("苏州新区", "苏州"),
    ("江宁", "南京"),
    ("仙林", "南京"),
    ("武昌", "武汉"),
    ("汉口", "武汉"),
    ("天河机场", "武汉"),
    ("双流机场", "成都"),
    ("天府机场", "成都"),
    ("沙坪坝", "重庆"),
    ("江北机场", "重庆"),
    ("长水机场", "昆明"),
    ("龙洞堡", "贵阳"),
    ("美兰", "海口"),
    ("凤凰机场", "三亚"),
    ("白洋淀", "雄安新区"),
    ("雄安", "雄安新区"),
];

/// 将高铁/火车站名映射为标准城市名（支持非同名枢纽站与方位后缀剥离）
#[must_use]
pub fn resolve_station_city(raw_station: &str) -> String {
    let trimmed = raw_station.trim().trim_end_matches('站');
    if trimmed.is_empty() {
        return String::new();
    }
    for (station, city) in SPECIAL_STATION_CITIES {
        if *station == trimmed {
            return (*city).to_string();
        }
    }
    for suffix in ["国际机场", "机场", "东", "西", "南", "北"] {
        if let Some(base) = trimmed.strip_suffix(suffix)
            && base.chars().count() >= 2
        {
            return base.to_string();
        }
    }
    trimmed.to_string()
}

fn normalize_12306_date(raw: Option<&str>) -> String {
    if let Some(d) = raw.map(str::trim).filter(|s| !s.is_empty()) {
        let digits: String = d.chars().filter(char::is_ascii_digit).collect();
        if digits.len() == 8 {
            return digits;
        }
    }
    Utc::now().format("%Y%m%d").to_string()
}

async fn query_12306_train_summary(train_code: &str, date_yyyymmdd: &str) -> Result<Value, String> {
    let client = Client::builder()
        .timeout(Duration::from_secs(6))
        .user_agent("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36")
        .build()
        .map_err(|e| format!("初始化 HTTP 客户端失败：{e}"))?;

    let search_url = format!(
        "https://search.12306.cn/search/v1/train/search?keyword={}&date={}",
        train_code.trim().to_ascii_uppercase(),
        date_yyyymmdd
    );
    let resp = client
        .get(&search_url)
        .send()
        .await
        .map_err(|e| format!("查询 12306 车次失败：{e}"))?;
    let body: Value = resp
        .json()
        .await
        .map_err(|e| format!("解析 12306 响应失败：{e}"))?;

    let matched = body
        .get("data")
        .and_then(Value::as_array)
        .and_then(|arr| {
            let target = train_code.trim().to_ascii_uppercase();
            arr.iter()
                .find(|item| {
                    item.get("station_train_code")
                        .and_then(Value::as_str)
                        .is_some_and(|c| c.eq_ignore_ascii_case(&target))
                })
                .or_else(|| arr.first())
        })
        .ok_or_else(|| format!("未查到车次 {train_code}（日期 {date_yyyymmdd}）"))?;

    let from_station = matched
        .get("from_station")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let to_station = matched
        .get("to_station")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let train_no = matched
        .get("train_no")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();

    Ok(json!({
        "train_code": matched.get("station_train_code").and_then(Value::as_str).unwrap_or(train_code),
        "train_no": train_no,
        "date": date_yyyymmdd,
        "from_station": from_station,
        "from_city": resolve_station_city(&from_station),
        "to_station": to_station,
        "to_city": resolve_station_city(&to_station),
        "total_stops": matched.get("total_num").and_then(Value::as_str).unwrap_or(""),
    }))
}

/// 内置 12306 车站城市归属与车次行程核验工具（零外部运行时，专为差旅报销裁剪输出）
#[derive(Debug, Default)]
pub struct RailRouteLookupTool;

impl RailRouteLookupTool {
    #[must_use]
    pub const fn new() -> Self {
        Self
    }
}

#[async_trait]
impl AgentTool for RailRouteLookupTool {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: "rail_route_lookup".to_string(),
            description: "查询中国铁路高铁/火车站所属城市（如虹桥→上海、虎门→东莞、清河→北京）及 12306 车次始发终到站，用于核对差旅城市归属与出差窗口。".to_string(),
            parameters_schema: json!({
                "type": "object",
                "properties": {
                    "station": {
                        "type": "string",
                        "description": "可选：火车站名（如 '上海虹桥'、'虎门'、'清河'），返回标准城市名"
                    },
                    "train_code": {
                        "type": "string",
                        "description": "可选：车次号（如 'G123'、'D321'），查询该车次始发终到站与所属城市"
                    },
                    "date": {
                        "type": "string",
                        "description": "可选：乘车日期 YYYY-MM-DD（默认当天）"
                    }
                }
            }),
            permission: ToolPermission::ExternalRead,
        }
    }

    async fn execute(
        &self,
        _tool_call_id: &str,
        args: Value,
        _ctx: &ToolContext,
    ) -> Result<ToolOutcome, AgentError> {
        let station = args
            .get("station")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty());
        let train_code = args
            .get("train_code")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty());
        let date = normalize_12306_date(args.get("date").and_then(Value::as_str));

        let mut out = serde_json::Map::new();
        if let Some(st) = station {
            out.insert("station".to_string(), json!(st));
            out.insert("city".to_string(), json!(resolve_station_city(st)));
        }
        if let Some(code) = train_code {
            match query_12306_train_summary(code, &date).await {
                Ok(route) => {
                    out.insert("train".to_string(), route);
                    out.insert("online_lookup".to_string(), json!(true));
                }
                Err(err) => {
                    out.insert("online_lookup".to_string(), json!(false));
                    out.insert("lookup_note".to_string(), json!(err));
                }
            }
        }
        if out.is_empty() {
            return Ok(ToolOutcome::Completed(json!({
                "error": "请至少提供 station（车站名）或 train_code（车次号）"
            })));
        }
        Ok(ToolOutcome::Completed(Value::Object(out)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_non_obvious_and_directional_rail_stations() {
        assert_eq!(resolve_station_city("上海虹桥站"), "上海");
        assert_eq!(resolve_station_city("虎门"), "东莞");
        assert_eq!(resolve_station_city("清河"), "北京");
        assert_eq!(resolve_station_city("杭州东"), "杭州");
        assert_eq!(resolve_station_city("深圳北站"), "深圳");
        assert_eq!(resolve_station_city("双流机场"), "成都");
    }

    #[test]
    fn normalizes_dates_to_yyyymmdd() {
        assert_eq!(normalize_12306_date(Some("2026-10-29")), "20261029");
        assert_eq!(normalize_12306_date(Some("20261029")), "20261029");
    }
}
