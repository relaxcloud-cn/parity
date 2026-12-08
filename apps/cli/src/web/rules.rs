use std::collections::{HashMap, HashSet};

use axum::Json;
use axum::extract::{Path as AxumPath, State};
use axum::http::StatusCode;
use chrono::Utc;
use invoice_core::db::HabitSuggestionRecord;
use invoice_core::model::{Invoice, InvoiceCategory, MemoryEntry};
use serde_json::{Value, json};

use crate::web::habit_agent::{HabitDistillTrigger, trigger_background_habit_distillation};
use crate::web::habit_dedup::is_habit_already_covered;
use crate::web::server::ServerState;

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

fn infer_home_city_name(invoices: &[Invoice], memories: &[MemoryEntry]) -> Option<(String, usize)> {
    if let Some(mem) = memories.iter().find(|m| m.key == "home_city") {
        let first = mem
            .content
            .split(['（', '(', '，', ',', ' '])
            .next()
            .unwrap_or("")
            .trim()
            .trim_end_matches('市');
        if !first.is_empty() {
            return Some((first.to_string(), 1));
        }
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
    freq.into_iter()
        .max_by_key(|(_, c)| *c)
        .filter(|(_, c)| *c >= 2)
}

fn fallback_travel_suggestion(
    invoices: &[Invoice],
    home_name: Option<&str>,
) -> Option<HabitSuggestionRecord> {
    let mut dest_counts: HashMap<String, usize> = HashMap::new();
    for inv in invoices {
        if let Some(ref rail) = inv.rail_meta {
            for st in [&rail.from_station, &rail.to_station] {
                let city = normalize_station_city(st);
                if !city.is_empty() && home_name.is_none_or(|h| !h.contains(&city)) {
                    *dest_counts.entry(city).or_insert(0) += 1;
                }
            }
        }
    }
    if dest_counts.is_empty() {
        return None;
    }
    let mut entries: Vec<(String, usize)> = dest_counts.into_iter().collect();
    entries.sort_by(|a, b| b.1.cmp(&a.1));
    let total: usize = entries.iter().map(|e| e.1).sum();
    let summary = entries
        .iter()
        .take(3)
        .map(|(dest, _)| {
            format!("前往 {dest} 的高铁、当地接驳打车与住宿 → 差旅报销（可补充项目名）")
        })
        .collect::<Vec<_>>()
        .join("；");
    Some(HabitSuggestionRecord {
        key: "project_city_map".to_string(),
        label: "出差目的地与项目映射".to_string(),
        suggested_content: summary,
        evidence: format!("从你的 {total} 笔历史差旅/铁路票据中提炼的高频出差地"),
        source_count: total,
        status: "pending".to_string(),
        updated_at: Utc::now(),
    })
}

fn fallback_local_taxi_suggestion(
    invoices: &[Invoice],
    home_name: Option<&str>,
) -> Option<HabitSuggestionRecord> {
    let mut local_taxi_count = 0usize;
    let mut local_routes: Vec<String> = Vec::new();
    for inv in invoices {
        let Some(ref taxi) = inv.taxi_meta else {
            continue;
        };
        let is_local = match (home_name, taxi.city.as_deref()) {
            (Some(h), Some(c)) => c.trim().trim_end_matches('市') == h,
            (Some(h), None) => taxi.origin.contains(h) || taxi.destination.contains(h),
            (None, _) => true,
        };
        if !is_local {
            continue;
        }
        local_taxi_count += 1;
        if !taxi.origin.trim().is_empty() && !taxi.destination.trim().is_empty() {
            let pair = format!("{} ↔ {}", taxi.origin.trim(), taxi.destination.trim());
            if !local_routes.contains(&pair) && local_routes.len() < 2 {
                local_routes.push(pair);
            }
        }
    }
    if local_taxi_count == 0 {
        return None;
    }
    let route_note = if local_routes.is_empty() {
        String::new()
    } else {
        format!("（本地常见路线：{}）", local_routes.join("、"))
    };
    Some(HabitSuggestionRecord {
        key: "overtime_taxi_window".to_string(),
        label: "本地加班打车习惯".to_string(),
        suggested_content: format!(
            "工作日 20:00 后从办公地返回居住地及周末加班打车归为日常报销{route_note}；普通早高峰通勤标疑确认"
        ),
        evidence: format!("基于 {local_taxi_count} 笔常驻城市网约车记录提炼"),
        source_count: local_taxi_count,
        status: "pending".to_string(),
        updated_at: Utc::now(),
    })
}

/// 当未配置模型或离线时的兜底提炼（按常驻城市/出差城市严格隔离，避免异地打车混入本地加班）
pub fn build_fallback_suggestions(
    invoices: &[Invoice],
    memories: &[MemoryEntry],
    dismissed: &[String],
) -> Vec<HabitSuggestionRecord> {
    let existing: HashSet<String> = memories
        .iter()
        .map(|m| m.key.clone())
        .chain(dismissed.iter().cloned())
        .collect();
    let now = Utc::now();
    let mut out = Vec::new();

    let inferred_home = infer_home_city_name(invoices, memories);
    let home_name = inferred_home.as_ref().map(|(c, _)| c.as_str());

    if !existing.contains("home_city")
        && let Some((ref city, count)) = inferred_home
    {
        out.push(HabitSuggestionRecord {
            key: "home_city".to_string(),
            label: "常驻办公城市".to_string(),
            suggested_content: format!("{city}（市内消费默认归日常/招待，跨城往返默认归差旅）"),
            evidence: format!("来自你的 {count} 次历史交通记录，高频枢纽均为「{city}」"),
            source_count: count,
            status: "pending".to_string(),
            updated_at: now,
        });
    }

    if !existing.contains("project_city_map")
        && let Some(rec) = fallback_travel_suggestion(invoices, home_name)
    {
        out.push(rec);
    }

    if !existing.contains("overtime_taxi_window")
        && let Some(rec) = fallback_local_taxi_suggestion(invoices, home_name)
    {
        out.push(rec);
    }

    if !existing.contains("dining_invoice_policy") {
        let count = invoices
            .iter()
            .filter(|i| {
                i.category == InvoiceCategory::Entertainment || i.entertainment_meta.is_some()
            })
            .count();
        if count > 0 {
            out.push(HabitSuggestionRecord {
                key: "dining_invoice_policy".to_string(),
                label: "餐饮与业务招待习惯".to_string(),
                suggested_content:
                    "客户商务用餐归为业务招待（需补齐招待地址与事由），个人出差简餐归差旅/日常"
                        .to_string(),
                evidence: format!("检测到历史台账中有 {count} 笔业务招待类消费记录"),
                source_count: count,
                status: "pending".to_string(),
                updated_at: now,
            });
        }
    }

    out
}

/// `GET /api/memories/suggestions`：直接读取旁路智能体沉淀在 `SQLite` 的待确认习惯建议（秒开不阻塞）
pub async fn get_memory_suggestions(State(state): State<ServerState>) -> Json<Value> {
    let (suggestions, memories, has_invoices) = {
        let Ok(guard) = state.ledger.lock() else {
            return Json(json!({ "suggestions": [], "discovering": false }));
        };
        let list = guard.list_pending_habit_suggestions().unwrap_or_default();
        let mems = guard.list_memories().unwrap_or_default();
        let invs = guard.list_invoices(None).unwrap_or_default();
        (list, mems, !invs.is_empty())
    };

    let filtered: Vec<HabitSuggestionRecord> = suggestions
        .into_iter()
        .filter(|s| !is_habit_already_covered(&s.key, &s.suggested_content, &memories))
        .collect();

    let mut discovering = state.habit_distiller.is_running();
    if filtered.is_empty() && has_invoices && !discovering {
        discovering =
            trigger_background_habit_distillation(state.clone(), HabitDistillTrigger::ColdStart);
    }

    Json(json!({
        "suggestions": filtered,
        "discovering": discovering,
    }))
}

/// `POST /api/memories/discover`：手动触发旁路后台智能体重新分析历史票据与公开地标
pub async fn post_discover_habits(State(state): State<ServerState>) -> Json<Value> {
    let discovering =
        trigger_background_habit_distillation(state.clone(), HabitDistillTrigger::Manual);
    Json(json!({ "discovering": discovering }))
}

/// `POST /api/memories/suggestions/{key}/dismiss`：持久化忽略某条建议
pub async fn post_dismiss_habit_suggestion(
    State(state): State<ServerState>,
    AxumPath(key): AxumPath<String>,
) -> Result<Json<Value>, StatusCode> {
    let guard = state
        .ledger
        .lock()
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    let _ = guard
        .set_habit_suggestion_status(key.trim(), "dismissed")
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    Ok(Json(json!({ "ok": true })))
}
