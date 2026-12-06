use std::collections::HashSet;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use chrono::{Datelike, Utc, Weekday};
use invoice_agent::agui::{AgUiEvent, EventSink};
use invoice_agent::runtime::{AgentRuntime, AgentSession};
use invoice_agent::tool::ToolRegistry;
use invoice_agent::tools::search_tools::WebSearchTool;
use invoice_core::db::HabitSuggestionRecord;
use invoice_core::model::{Invoice, InvoiceCategory, MemoryEntry};
use serde::Deserialize;
use serde_json::json;

use crate::web::rules::build_fallback_suggestions;
use crate::web::server::ServerState;

const HABIT_DISTILLER_SYSTEM_PROMPT: &str = "\
你是企业差旅与费用报销系统的「旁路习惯提炼专家」，在后台默默分析用户的脱敏历史票据，沉淀高价值的个人报销习惯建议（绝不与用户闲聊）。\n\
\n\
## 核心提炼原则（必须严格遵守）\n\
1. **严格隔离「常驻城市」与「异地出差地」**：\n\
   - 先从高铁往返频次和网约车城市分布判断用户的常驻办公城市。\n\
   - **绝对禁止**把异地出差城市的打车路线（例如异地高铁站 ↔ 异地企业大厦/餐馆）混入本地「加班打车」规则！\n\
2. **出差地、企业地标与项目深度绑定**：\n\
   - 将同一出差地的高铁/机票、当地打车（含起终点写字楼/企业大厦）、当地酒店与餐饮合并提炼，绑定为一条清晰的业务化差旅习惯。\n\
   - 如果打车起终点出现具体企业大厦、园区或总部名称，务必据此推测可能对应的客户或项目方向（标注“如确认对应某项目可补充/微调”），让用户一眼看懂并一键「记住」。\n\
3. **按真实企业报销逻辑做「路线 × 时间段 × 工作日/周末」联合判定（严禁一刀切）**：\n\
   - **加班打车**：同一条「办公地/地铁接驳 ↔ 居住地」路线，不能一刀切说“全部可报”或“全部不可报”，必须绑定**时间段条件**——请结合记录里的 `start_time`（上车时间）与 `day_type`（工作日/周末）提炼加班时段（如工作日 20:00 或 21:00 后、周末/法定节假日全天归加班打车；非加班时段如早高峰标疑提醒确认）。\n\
   - **市内因公外出 / 客户拜访**：常驻城市「办公地 ↔ 客户写字楼」，工作时间即可报销，不受晚间加班时段限制。\n\
   - **出差差旅**：异地高铁/机票 + 异地打车 + 异地住宿/餐饮，绑定目的地与客户/项目，不受加班时段限制。\n\
   - 不同业务场景拆成独立建议，不要揉成一条大杂烩。\n\
4. **遇到不确定的大厦/写字楼/商户，主动调用 `web_search` 查证**：\n\
   - 当行程单中的写字楼、产业园、大厦或商户不确定在哪个城市或属于哪家企业时，调用 `web_search` 查询其公开地址与所属企业。\n\
   - 严禁在搜索词中传入金额、人名、发票号、税号或任何私人信息，只传公开地标或企业简称。\n\
   - 最多调用 3 次 `web_search`，查完即输出结论。\n\
5. **严格增量去重、绝不重复提炼**：\n\
   - 仔细阅读 `existing_memories` 的 key 和全部内容：凡是已被已有习惯覆盖的主题（例如常驻城市、公司办公地、加班打车时段/路线、客户拜访路线、某出差地规则等），**严禁换个 key 或换种表述重复提炼**。\n\
   - 用户已忽略的 key（`dismissed_keys`）也不要再提。\n\
   - 只基于台账里真实存在的增量信息提炼 0~4 条真正有价值的新习惯；**若没有新的增量习惯，直接输出空数组 `[]`**。\n\
\n\
## 输出格式（严格 JSON 数组，不要输出任何额外解释文字）\n\
```json\n\
[\n\
  {\n\
    \"key\": \"travel_dest_slug 或 home_city 或 overtime_taxi_window 或 dining_invoice_policy\",\n\
    \"label\": \"简短业务标题（如：某地出差与客户项目、本地加班打车习惯）\",\n\
    \"suggestedContent\": \"自然、业务化的一两句话，直接写清地点绑定与归类方式\",\n\
    \"evidence\": \"简短依据（如：结合 4 笔高铁与 3 笔当地接驳打车提炼）\",\n\
    \"sourceCount\": 4\n\
  }\n\
]\n\
```";

#[derive(Default)]
pub struct HabitDistillerState {
    running: AtomicBool,
    last_fingerprint: Mutex<Option<String>>,
}

impl HabitDistillerState {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn is_running(&self) -> bool {
        self.running.load(Ordering::SeqCst)
    }
}

struct RunningResetGuard(Arc<HabitDistillerState>);

impl Drop for RunningResetGuard {
    fn drop(&mut self) {
        self.0.running.store(false, Ordering::SeqCst);
    }
}

#[derive(Default)]
struct SilentTextSink {
    text: Mutex<String>,
}

impl EventSink for SilentTextSink {
    fn emit(&self, event: AgUiEvent) {
        if let AgUiEvent::TextMessageContent { delta, .. } = event
            && let Ok(mut buf) = self.text.lock()
        {
            buf.push_str(&delta);
        }
    }
}

impl SilentTextSink {
    fn take_text(&self) -> String {
        self.text.lock().map(|g| g.clone()).unwrap_or_default()
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawSuggestion {
    key: String,
    label: String,
    suggested_content: String,
    #[serde(default)]
    evidence: String,
    #[serde(default = "default_source_count")]
    source_count: usize,
}

fn default_source_count() -> usize {
    1
}

fn compute_ledger_fingerprint(invoices: &[Invoice], memories: &[MemoryEntry]) -> String {
    let inv_count = invoices.len();
    let max_date = invoices
        .iter()
        .filter_map(Invoice::effective_date)
        .max()
        .map_or_else(String::new, |d| d.to_string());
    let mem_keys: Vec<&str> = memories.iter().map(|m| m.key.as_str()).collect();
    format!("{inv_count}|{max_date}|{}", mem_keys.join(","))
}

fn build_anonymized_digest(
    invoices: &[Invoice],
    memories: &[MemoryEntry],
    dismissed: &[String],
) -> String {
    let mut rail_rows = Vec::new();
    let mut taxi_rows = Vec::new();
    let mut other_rows = Vec::new();

    for inv in invoices.iter().take(80) {
        if let Some(ref rail) = inv.rail_meta {
            rail_rows.push(json!({
                "date": inv.issue_date,
                "from": rail.from_station,
                "to": rail.to_station,
                "project": inv.project_name,
                "category": format!("{:?}", inv.category),
            }));
        } else if let Some(ref taxi) = inv.taxi_meta {
            let day_type = inv.issue_date.map(|d| {
                if matches!(d.weekday(), Weekday::Sat | Weekday::Sun) {
                    "周末"
                } else {
                    "工作日"
                }
            });
            taxi_rows.push(json!({
                "date": inv.issue_date,
                "day_type": day_type,
                "start_time": taxi.start_time,
                "city": taxi.city,
                "origin": taxi.origin,
                "destination": taxi.destination,
                "description": inv.description,
                "project": inv.project_name,
                "category": format!("{:?}", inv.category),
            }));
        } else if matches!(
            inv.category,
            InvoiceCategory::Travel | InvoiceCategory::Entertainment | InvoiceCategory::Daily
        ) {
            other_rows.push(json!({
                "date": inv.issue_date,
                "vendor": inv.seller_name,
                "category": format!("{:?}", inv.category),
                "project": inv.project_name,
                "description": inv.description,
            }));
        }
    }

    let existing_memories: Vec<_> = memories
        .iter()
        .map(|m| json!({ "key": m.key, "content": m.content }))
        .collect();

    let payload = json!({
        "existing_memories": existing_memories,
        "dismissed_keys": dismissed,
        "rail_trips": rail_rows,
        "taxi_trips": taxi_rows,
        "other_expenses": other_rows.into_iter().take(25).collect::<Vec<_>>(),
    });
    format!(
        "请分析以下脱敏历史报销摘要，必要时调用 web_search 查证陌生大厦/地标的所在城市与所属企业，然后严格输出 JSON 数组：\n{}",
        serde_json::to_string_pretty(&payload).unwrap_or_default()
    )
}

fn extract_json_array(raw: &str) -> Option<Vec<RawSuggestion>> {
    let trimmed = raw.trim();
    if let Ok(parsed) = serde_json::from_str::<Vec<RawSuggestion>>(trimmed) {
        return Some(parsed);
    }
    let start = trimmed.find('[')?;
    let end = trimmed.rfind(']')?;
    if end <= start {
        return None;
    }
    serde_json::from_str::<Vec<RawSuggestion>>(&trimmed[start..=end]).ok()
}

/// 触发旁路后台习惯提炼智能体（完全独立上下文、不阻塞主会话、单飞防重入）
pub fn trigger_background_habit_distillation(state: ServerState, force: bool) -> bool {
    let (invoices, memories, dismissed) = {
        let Ok(guard) = state.ledger.lock() else {
            return false;
        };
        let invs = guard.list_invoices(None).unwrap_or_default();
        let mems = guard.list_memories().unwrap_or_default();
        let dis = guard.list_dismissed_habit_keys().unwrap_or_default();
        (invs, mems, dis)
    };

    if invoices.is_empty() {
        return false;
    }

    let fingerprint = compute_ledger_fingerprint(&invoices, &memories);
    if !force
        && let Ok(last) = state.habit_distiller.last_fingerprint.lock()
        && last.as_deref() == Some(fingerprint.as_str())
    {
        return false;
    }

    if state
        .habit_distiller
        .running
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return true;
    }

    let distiller = Arc::clone(&state.habit_distiller);
    tokio::spawn(async move {
        let _guard = RunningResetGuard(Arc::clone(&distiller));
        run_side_channel_distillation(&state, &invoices, &memories, &dismissed, &fingerprint).await;
    });
    true
}

fn canonical_habit_topic(key: &str) -> Option<&'static str> {
    let k = key.trim().to_ascii_lowercase();
    if matches!(k.as_str(), "home_city" | "base_city" | "resident_city") {
        return Some("home_city");
    }
    if k.contains("office") || k.contains("workplace") || k.contains("company_address") {
        return Some("office_location");
    }
    if k.contains("overtime") || k.contains("late_taxi") {
        return Some("overtime_taxi");
    }
    if k.contains("client_visit") || k.contains("customer_visit") {
        return Some("client_visit");
    }
    if k.contains("dining") || k.contains("entertainment") {
        return Some("dining_policy");
    }
    None
}

fn content_bigrams(text: &str) -> HashSet<(char, char)> {
    let chars: Vec<char> = text
        .chars()
        .filter(|c| c.is_alphanumeric())
        .map(|c| c.to_ascii_lowercase())
        .collect();
    chars.windows(2).map(|w| (w[0], w[1])).collect()
}

/// 判断候选建议是否已被用户已有报销习惯覆盖（精确 key + 同类主题 key + 高重合内容去重）
pub fn is_habit_already_covered(key: &str, content: &str, memories: &[MemoryEntry]) -> bool {
    let key_trimmed = key.trim();
    let cand_topic = canonical_habit_topic(key_trimmed);
    let cand_grams = content_bigrams(content);

    for mem in memories {
        if mem.key.trim() == key_trimmed {
            return true;
        }
        if let (Some(t1), Some(t2)) = (cand_topic, canonical_habit_topic(&mem.key))
            && t1 == t2
        {
            return true;
        }
        if cand_grams.len() >= 6 {
            let mem_grams = content_bigrams(&mem.content);
            let overlap = cand_grams.intersection(&mem_grams).count();
            if overlap * 100 >= cand_grams.len() * 55 {
                return true;
            }
        }
    }
    false
}

async fn run_side_channel_distillation(
    state: &ServerState,
    invoices: &[Invoice],
    memories: &[MemoryEntry],
    dismissed: &[String],
    fingerprint: &str,
) {
    let dismissed_set: HashSet<String> = dismissed.iter().cloned().collect();

    let maybe_llm = state
        .runtime
        .read()
        .ok()
        .and_then(|g| g.as_ref().map(|rt| rt.llm_client()));

    let mut records: Option<Vec<HabitSuggestionRecord>> = None;

    if let Some(llm) = maybe_llm {
        let mut registry = ToolRegistry::new();
        registry.register(Arc::new(WebSearchTool::new()));
        let side_runtime = AgentRuntime::new(llm, registry);
        let mut side_session = AgentSession::new(HABIT_DISTILLER_SYSTEM_PROMPT.to_string(), 6);
        let sink = SilentTextSink::default();
        let prompt = build_anonymized_digest(invoices, memories, dismissed);
        let started_at = Utc::now();

        let turn_res = tokio::time::timeout(
            Duration::from_secs(45),
            side_runtime.start_turn(&mut side_session, prompt, &sink),
        )
        .await;
        let ok = matches!(turn_res, Ok(Ok(_)));
        crate::web::usage::record_state_agent_run(
            state,
            "habit_distiller",
            ok,
            &side_session,
            started_at,
        );
        if ok {
            let reply = sink.take_text();
            if let Some(parsed) = extract_json_array(&reply) {
                let now = Utc::now();
                let cleaned: Vec<HabitSuggestionRecord> = parsed
                    .into_iter()
                    .filter(|item| {
                        let k = item.key.trim();
                        let c = item.suggested_content.trim();
                        !k.is_empty()
                            && !c.is_empty()
                            && !dismissed_set.contains(k)
                            && !is_habit_already_covered(k, c, memories)
                    })
                    .take(4)
                    .map(|item| HabitSuggestionRecord {
                        key: item.key.trim().to_string(),
                        label: if item.label.trim().is_empty() {
                            "报销习惯建议".to_string()
                        } else {
                            item.label.trim().to_string()
                        },
                        suggested_content: item.suggested_content.trim().to_string(),
                        evidence: if item.evidence.trim().is_empty() {
                            "由后台智能体结合历史行程与地标查证提炼".to_string()
                        } else {
                            item.evidence.trim().to_string()
                        },
                        source_count: item.source_count.max(1),
                        status: "pending".to_string(),
                        updated_at: now,
                    })
                    .collect();
                // 即使模型返回空数组 []，也表示无增量新习惯，不再回退塞入兜底重复建议
                records = Some(cleaned);
            }
        }
    }

    let final_records: Vec<HabitSuggestionRecord> = records
        .unwrap_or_else(|| build_fallback_suggestions(invoices, memories, dismissed))
        .into_iter()
        .filter(|r| !is_habit_already_covered(&r.key, &r.suggested_content, memories))
        .collect();

    if let Ok(guard) = state.ledger.lock() {
        let _ = guard.replace_pending_habit_suggestions(&final_records);
    }
    if let Ok(mut last) = state.habit_distiller.last_fingerprint.lock() {
        *last = Some(fingerprint.to_string());
    }
}

#[cfg(test)]
mod tests {
    use chrono::Utc;
    use invoice_core::model::MemoryEntry;

    use super::is_habit_already_covered;

    fn mem(key: &str, content: &str) -> MemoryEntry {
        MemoryEntry {
            key: key.to_string(),
            content: content.to_string(),
            updated_at: Utc::now(),
        }
    }

    #[test]
    fn dedup_catches_exact_key_synonym_topic_and_content_overlap() {
        let saved = vec![
            mem("company_office_keywords", "办公地为示例大厦A座"),
            mem(
                "habit_custom_1",
                "工作日21点后从示例大厦打车回家属于加班返程可报销",
            ),
        ];

        assert!(is_habit_already_covered(
            "company_office_keywords",
            "任意",
            &saved
        ));
        assert!(is_habit_already_covered(
            "office_location",
            "办公地变更",
            &saved
        ));
        assert!(is_habit_already_covered(
            "late_night_rule",
            "工作日21点后从示例大厦打车回家属于加班返程可报销",
            &saved
        ));
        assert!(!is_habit_already_covered(
            "travel_dest_city_b",
            "前往示例城市B的高铁与当地接驳打车归差旅费用",
            &saved
        ));
    }
}
