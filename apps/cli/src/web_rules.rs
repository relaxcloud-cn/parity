use std::collections::{HashMap, HashSet};

use axum::Json;
use axum::extract::State;
use invoice_core::model::{Invoice, InvoiceCategory};
use serde::Serialize;
use serde_json::{Value, json};

use crate::web_server::ServerState;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuleSuggestionDto {
    pub key: String,
    pub label: String,
    pub suggested_content: String,
    pub evidence: String,
    pub source_count: usize,
}

fn normalize_station_city(raw: &str) -> String {
    let trimmed = raw.trim().trim_end_matches('站');
    for suffix in ["东", "西", "南", "北"] {
        if trimmed.chars().count() >= 3
            && let Some(stripped) = trimmed.strip_suffix(suffix)
        {
            return stripped.to_string();
        }
    }
    trimmed.to_string()
}

fn suggest_home_city(
    invoices: &[Invoice],
    existing: &HashSet<String>,
) -> Option<RuleSuggestionDto> {
    if existing.contains("home_city") {
        return None;
    }
    let mut freq: HashMap<String, usize> = HashMap::new();
    for inv in invoices {
        if let Some(ref rail) = inv.rail_meta {
            for st in [&rail.from_station, &rail.to_station] {
                let city = normalize_station_city(st);
                if !city.is_empty() {
                    *freq.entry(city).or_insert(0) += 1;
                }
            }
        }
        if let Some(ref taxi) = inv.taxi_meta
            && let Some(ref city) = taxi.city
        {
            let clean = city.trim().trim_end_matches('市').to_string();
            if !clean.is_empty() {
                *freq.entry(clean).or_insert(0) += 1;
            }
        }
    }
    let (top_city, count) = freq.into_iter().max_by_key(|(_, c)| *c)?;
    if count < 2 {
        return None;
    }
    Some(RuleSuggestionDto {
        key: "home_city".to_string(),
        label: "常驻办公城市".to_string(),
        suggested_content: format!("{top_city}（市内消费默认归日常/招待，跨城往返默认归差旅）"),
        evidence: format!("来自你的 {count} 次历史交通/出行记录，高频枢纽均为「{top_city}」"),
        source_count: count,
    })
}

fn suggest_travel_project_map(
    invoices: &[Invoice],
    existing: &HashSet<String>,
    home_city: Option<&str>,
) -> Option<RuleSuggestionDto> {
    if existing.contains("project_city_map") {
        return None;
    }
    let mut dest_projects: HashMap<String, (usize, Option<String>)> = HashMap::new();
    for inv in invoices {
        if let Some(ref rail) = inv.rail_meta {
            for st in [&rail.from_station, &rail.to_station] {
                let city = normalize_station_city(st);
                if city.is_empty() || home_city.is_some_and(|h| h.contains(&city)) {
                    continue;
                }
                let entry = dest_projects.entry(city).or_insert((0, None));
                entry.0 += 1;
                if entry.1.is_none() && inv.project_name.is_some() {
                    entry.1.clone_from(&inv.project_name);
                }
            }
        } else if inv.category == InvoiceCategory::Travel
            && let Some(ref proj) = inv.project_name
            && !proj.trim().is_empty()
        {
            let entry = dest_projects
                .entry(proj.trim().to_string())
                .or_insert((0, Some(proj.trim().to_string())));
            entry.0 += 1;
        }
    }
    if dest_projects.is_empty() {
        return None;
    }
    let mut entries: Vec<(String, usize, Option<String>)> = dest_projects
        .into_iter()
        .map(|(k, (c, p))| (k, c, p))
        .collect();
    entries.sort_by(|a, b| b.1.cmp(&a.1));

    let total: usize = entries.iter().map(|e| e.1).sum();
    let summary = entries
        .iter()
        .take(3)
        .map(|(dest, _, proj)| match proj {
            Some(p) => format!("{dest} → {p}（差旅报销）"),
            None => format!("前往 {dest} 的交通与住宿 → 差旅报销（可补充项目名）"),
        })
        .collect::<Vec<_>>()
        .join("；");

    Some(RuleSuggestionDto {
        key: "project_city_map".to_string(),
        label: "出差目的地与项目映射".to_string(),
        suggested_content: summary,
        evidence: format!("从你的 {total} 笔历史差旅/铁路票据中自动提炼的高频出差地"),
        source_count: total,
    })
}

fn suggest_taxi_commute_rule(
    invoices: &[Invoice],
    existing: &HashSet<String>,
) -> Option<RuleSuggestionDto> {
    if existing.contains("overtime_taxi_window") && existing.contains("office_location") {
        return None;
    }
    let mut taxi_count = 0usize;
    let mut route_samples: Vec<String> = Vec::new();
    for inv in invoices {
        let is_taxi = inv.taxi_meta.is_some()
            || inv.seller_name.contains("滴滴")
            || inv.description.contains("打车")
            || inv.description.contains("网约车");
        if !is_taxi {
            continue;
        }
        taxi_count += 1;
        if let Some(ref taxi) = inv.taxi_meta
            && !taxi.origin.trim().is_empty()
            && !taxi.destination.trim().is_empty()
        {
            let pair = format!("{} ↔ {}", taxi.origin.trim(), taxi.destination.trim());
            if !route_samples.contains(&pair) && route_samples.len() < 2 {
                route_samples.push(pair);
            }
        }
    }
    if taxi_count == 0 {
        return None;
    }

    if !existing.contains("overtime_taxi_window") {
        let route_note = if route_samples.is_empty() {
            String::new()
        } else {
            format!("（常见路线：{}）", route_samples.join("、"))
        };
        return Some(RuleSuggestionDto {
            key: "overtime_taxi_window".to_string(),
            label: "加班打车判定与地点锚点".to_string(),
            suggested_content: format!(
                "工作日 20:00 后从办公地返回居住地及周末加班打车归为日常报销{route_note}；普通早高峰通勤打车标疑提醒确认"
            ),
            evidence: format!(
                "检测到你的台账中有 {taxi_count} 笔网约车报销记录，启用后可自动区分加班与普通通勤"
            ),
            source_count: taxi_count,
        });
    }
    None
}

fn suggest_dining_rule(
    invoices: &[Invoice],
    existing: &HashSet<String>,
) -> Option<RuleSuggestionDto> {
    if existing.contains("dining_invoice_policy") {
        return None;
    }
    let count = invoices
        .iter()
        .filter(|i| i.category == InvoiceCategory::Entertainment || i.entertainment_meta.is_some())
        .count();
    if count == 0 {
        return None;
    }
    Some(RuleSuggestionDto {
        key: "dining_invoice_policy".to_string(),
        label: "餐饮与业务招待规则".to_string(),
        suggested_content:
            "客户商务用餐归为业务招待（需补齐招待地址与事由），个人出差简餐归差旅/日常".to_string(),
        evidence: format!("检测到历史台账中有 {count} 笔业务招待类消费记录"),
        source_count: count,
    })
}

/// `GET /api/memories/suggestions`：基于本地真实历史票据自动提炼待审批规则提案（零编造、零延迟）
pub async fn get_memory_suggestions(State(state): State<ServerState>) -> Json<Value> {
    let (invoices, memories) = {
        let Ok(guard) = state.ledger.lock() else {
            return Json(json!({ "suggestions": [] }));
        };
        let invs = guard.list_invoices(None).unwrap_or_default();
        let mems = guard.list_memories().unwrap_or_default();
        (invs, mems)
    };

    let existing_keys: HashSet<String> = memories.iter().map(|m| m.key.clone()).collect();
    let home_city_val = memories
        .iter()
        .find(|m| m.key == "home_city")
        .map(|m| m.content.as_str());

    let mut suggestions = Vec::new();
    let home_suggestion = suggest_home_city(&invoices, &existing_keys);
    let inferred_home: Option<String> = home_city_val.map(str::to_string).or_else(|| {
        home_suggestion
            .as_ref()
            .map(|s| s.suggested_content.clone())
    });

    if let Some(s) = home_suggestion {
        suggestions.push(s);
    }
    if let Some(s) = suggest_travel_project_map(&invoices, &existing_keys, inferred_home.as_deref())
    {
        suggestions.push(s);
    }
    if let Some(s) = suggest_taxi_commute_rule(&invoices, &existing_keys) {
        suggestions.push(s);
    }
    if let Some(s) = suggest_dining_rule(&invoices, &existing_keys) {
        suggestions.push(s);
    }

    Json(json!({ "suggestions": suggestions }))
}
