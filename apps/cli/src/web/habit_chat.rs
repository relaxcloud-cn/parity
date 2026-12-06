use std::collections::HashSet;
use std::sync::{Arc, Mutex};

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use invoice_agent::agui::{AgUiEvent, EventSink};
use invoice_agent::llm::Message;
use invoice_agent::runtime::{AgentRuntime, AgentSession};
use invoice_agent::tool::ToolRegistry;
use invoice_agent::tools::habit_tools::{DeleteHabitTool, DismissSuggestionTool, SaveHabitTool};
use invoice_agent::tools::search_tools::WebSearchTool;
use serde::Deserialize;
use serde_json::{Value, json};

use crate::web::server::ServerState;
use crate::web::session::snapshot_memories;

#[derive(Debug, Deserialize)]
pub struct HabitChatMessage {
    pub role: String,
    pub content: String,
}

#[derive(Debug, Deserialize)]
pub struct HabitChatRequest {
    pub messages: Vec<HabitChatMessage>,
}

#[derive(Default)]
struct SilentReplySink {
    text: Mutex<String>,
}

impl EventSink for SilentReplySink {
    fn emit(&self, event: AgUiEvent) {
        if let AgUiEvent::TextMessageContent { delta, .. } = event
            && let Ok(mut buf) = self.text.lock()
        {
            buf.push_str(&delta);
        }
    }
}

impl SilentReplySink {
    fn text(&self) -> String {
        self.text.lock().map(|g| g.clone()).unwrap_or_default()
    }
}

fn build_habit_coach_prompt(state: &ServerState) -> String {
    let (memories, suggestions) = state.ledger.lock().map_or_else(
        |_| (Vec::new(), Vec::new()),
        |g| {
            (
                g.list_memories().unwrap_or_default(),
                g.list_pending_habit_suggestions().unwrap_or_default(),
            )
        },
    );

    let mem_json = serde_json::to_string_pretty(
        &memories
            .iter()
            .map(|m| json!({ "key": m.key, "content": m.content }))
            .collect::<Vec<_>>(),
    )
    .unwrap_or_else(|_| "[]".to_string());

    let sug_json = serde_json::to_string_pretty(
        &suggestions
            .iter()
            .map(|s| {
                json!({
                    "key": s.key,
                    "label": s.label,
                    "suggestedContent": s.suggested_content,
                })
            })
            .collect::<Vec<_>>(),
    )
    .unwrap_or_else(|_| "[]".to_string());

    format!(
        "你是「报销习惯」页面的专属习惯调教助理（与工作台审票会话完全隔离，只负责帮用户快速设定、修改、合并或删除报销习惯）。\n\
\n\
## 当前状态\n\
- 已记住的习惯：\n{mem_json}\n\
- 待确认的新发现：\n{sug_json}\n\
\n\
## 交互原则\n\
1. **直奔主题、动手就改**：用户说完意图（例如说明办公地/住处、给某个出差地补充项目名、修改加班打车时间、删掉某条建议），立刻调用 `save_habit` / `delete_habit` / `dismiss_suggestion` 落库，然后用简洁友好的中文告诉用户已经记住了什么。\n\
2. **查证陌生写字楼/企业**：用户提到不熟悉的写字楼、园区或公司名时，可调用 `web_search`（只传公开地标名）确认所在城市与企业归属后再帮用户记录。\n\
3. **首次引导访谈**：如果用户刚接入模型、还没有记住任何习惯，或者让助理一个个问，就一次只聚焦问 1~2 个轻松的问题（常驻城市与大概办公/居住片区 → 常见出差地与项目 → 加班打车/餐饮招待口径），不要一次甩大段表单。\n\
4. **严禁输出内部字段名或工具名**（不要在回复里出现 key 英文名、`save_habit` 等技术词），用业务人话沟通。"
    )
}

/// `POST /api/memories/chat`：报销习惯页专属独立 Agent 对话（不污染工作台主上下文）
pub async fn post_habit_chat(
    State(state): State<ServerState>,
    Json(req): Json<HabitChatRequest>,
) -> Result<Json<Value>, StatusCode> {
    let last_user = req
        .messages
        .iter()
        .rev()
        .find(|m| m.role == "user" && !m.content.trim().is_empty())
        .map(|m| m.content.trim().to_string())
        .ok_or(StatusCode::BAD_REQUEST)?;

    let Some(llm) = state
        .runtime
        .read()
        .ok()
        .and_then(|g| g.as_ref().map(|rt| rt.llm_client()))
    else {
        return Ok(Json(json!({
            "reply": "当前还没有接好大模型引擎。你可以先去左侧「系统设置」一键接入模型，我就能在这里陪你一起梳理报销习惯。",
            "memories": snapshot_memories(&state.ledger),
            "suggestions": state.ledger.lock().map_or_else(|_| Vec::new(), |g| g.list_pending_habit_suggestions().unwrap_or_default()),
        })));
    };

    let mut registry = ToolRegistry::new();
    registry.register(Arc::new(SaveHabitTool::new(Arc::clone(&state.ledger))));
    registry.register(Arc::new(DeleteHabitTool::new(Arc::clone(&state.ledger))));
    registry.register(Arc::new(DismissSuggestionTool::new(Arc::clone(
        &state.ledger,
    ))));
    registry.register(Arc::new(WebSearchTool::new()));

    let coach_runtime = AgentRuntime::new(llm, registry);
    let mut session = AgentSession::new(build_habit_coach_prompt(&state), 6);

    let prior_len = req.messages.len().saturating_sub(1);
    let skip = prior_len.saturating_sub(12);
    for msg in &req.messages[skip..prior_len] {
        let text = msg.content.trim();
        if text.is_empty() {
            continue;
        }
        if msg.role == "assistant" {
            session.messages.push(Message::assistant(text, Vec::new()));
        } else if msg.role == "user" {
            session.messages.push(Message::user(text));
        }
    }

    let sink = SilentReplySink::default();
    let reply = match coach_runtime
        .start_turn(&mut session, last_user, &sink)
        .await
    {
        Ok(_) => {
            let txt = sink.text();
            if txt.trim().is_empty() {
                "已经帮你更新好了，左侧列表已同步生效。".to_string()
            } else {
                txt
            }
        }
        Err(err) => format!("刚刚调整习惯时遇到一点小问题：{err}"),
    };

    let memories = snapshot_memories(&state.ledger);
    let mem_keys: HashSet<&str> = memories.iter().map(|m| m.key.as_str()).collect();
    let suggestions: Vec<_> = state
        .ledger
        .lock()
        .map_or_else(
            |_| Vec::new(),
            |g| g.list_pending_habit_suggestions().unwrap_or_default(),
        )
        .into_iter()
        .filter(|s| !mem_keys.contains(s.key.as_str()))
        .collect();

    Ok(Json(json!({
        "reply": reply,
        "memories": memories,
        "suggestions": suggestions,
    })))
}
