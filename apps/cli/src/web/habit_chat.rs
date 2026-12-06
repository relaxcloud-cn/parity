use std::collections::HashSet;
use std::convert::Infallible;
use std::sync::Arc;

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{IntoResponse, Response};
use invoice_agent::agui::{AgUiEvent, EventSink};
use invoice_agent::llm::Message;
use invoice_agent::runtime::{AgentRuntime, AgentSession};
use invoice_agent::tool::ToolRegistry;
use invoice_agent::tools::habit_tools::{DeleteHabitTool, DismissSuggestionTool, SaveHabitTool};
use invoice_agent::tools::search_tools::WebSearchTool;
use serde::Deserialize;
use serde_json::json;
use tokio::sync::mpsc;
use tokio_stream::StreamExt;
use tokio_stream::wrappers::UnboundedReceiverStream;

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

struct HabitSseSink {
    tx: mpsc::UnboundedSender<AgUiEvent>,
    state: ServerState,
}

impl HabitSseSink {
    fn emit_snapshot(&self) {
        let memories = snapshot_memories(&self.state.ledger);
        let mem_keys: HashSet<&str> = memories.iter().map(|m| m.key.as_str()).collect();
        let suggestions: Vec<_> = self
            .state
            .ledger
            .lock()
            .map_or_else(
                |_| Vec::new(),
                |g| g.list_pending_habit_suggestions().unwrap_or_default(),
            )
            .into_iter()
            .filter(|s| !mem_keys.contains(s.key.as_str()))
            .collect();
        let _ = self.tx.send(AgUiEvent::StateSnapshot {
            snapshot: json!({
                "memories": memories,
                "suggestions": suggestions,
            }),
        });
    }
}

impl EventSink for HabitSseSink {
    fn emit(&self, event: AgUiEvent) {
        let should_snapshot = matches!(event, AgUiEvent::ToolCallEnd { .. });
        let _ = self.tx.send(event);
        if should_snapshot {
            self.emit_snapshot();
        }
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
        "你是「报销习惯」页面的专属习惯调教助理（与工作台审票会话完全隔离，只负责帮用户快速设定、修改、拆分或删除报销习惯）。\n\
\n\
## 当前状态\n\
- 已记住的习惯：\n{mem_json}\n\
- 待确认的新发现：\n{sug_json}\n\
\n\
## 铁律（必须严格遵守）\n\
1. **必须先调用工具落库，严禁口头说“已改好”却没调工具**：凡是用户要求新增、修改、纠正、拆分或删除任何习惯，必须先实际调用 `save_habit` / `delete_habit` / `dismiss_suggestion` 等工具返回成功后，再回复用户确认。\n\
2. **一条习惯只管一件事（原子化拆分）**：绝对不要把「客户拜访」「加班打车」「异地出差」等不同业务场景揉成一条大杂烩！如果发现已有条目里混了多件事，主动拆分成独立条目保存（并删掉旧的大杂烩 key）：\n\
   - 客户拜访 / 市内因公外出：`client_visit_<slug>`\n\
   - 加班打车：`overtime_taxi_window`\n\
   - 异地出差与项目：`travel_<slug>` 或 `project_city_map`\n\
   - 常驻城市 / 办公地 / 居住地：`home_city` / `office_location` / `home_location`\n\
   - 餐饮与业务招待：`dining_invoice_policy`\n\
3. **符合真实企业财务报销口径**：严禁编造“日常通勤类”这种不存在的报销分类（普通上下班通勤本身不可报销，只能标疑剔除）。企业市内合规交通只有「加班打车」「市内因公外出/客户拜访」两类。\n\
4. **查证陌生写字楼/企业**：用户提到不熟悉的写字楼、园区或公司名时，可调用 `web_search`（只传公开地标名）确认所在城市与企业归属后再记录。\n\
5. **回复简洁自然，严禁泄露内部英文 key 或工具名**。"
    )
}

/// `POST /api/memories/chat`：报销习惯页专属独立 Agent 流式 SSE 对话（不污染工作台主上下文）
pub async fn post_habit_chat(
    State(state): State<ServerState>,
    Json(req): Json<HabitChatRequest>,
) -> Response {
    let Some(last_user) = req
        .messages
        .iter()
        .rev()
        .find(|m| m.role == "user" && !m.content.trim().is_empty())
        .map(|m| m.content.trim().to_string())
    else {
        return (StatusCode::BAD_REQUEST, "empty message").into_response();
    };

    let (tx, rx) = mpsc::unbounded_channel::<AgUiEvent>();
    let prior_messages = req.messages;

    tokio::spawn(async move {
        let sink = HabitSseSink {
            tx: tx.clone(),
            state: state.clone(),
        };

        let Some(llm) = state
            .runtime
            .read()
            .ok()
            .and_then(|g| g.as_ref().map(|rt| rt.llm_client()))
        else {
            let msg_id = "habit_no_llm".to_string();
            let _ = tx.send(AgUiEvent::TextMessageStart {
                message_id: msg_id.clone(),
                role: "assistant".to_string(),
            });
            let _ = tx.send(AgUiEvent::TextMessageContent {
                message_id: msg_id.clone(),
                delta: "当前还没有接好大模型引擎。你可以先去左侧「系统设置」一键接入模型，我就能在这里陪你一起梳理报销习惯。".to_string(),
            });
            let _ = tx.send(AgUiEvent::TextMessageEnd { message_id: msg_id });
            sink.emit_snapshot();
            let _ = tx.send(AgUiEvent::RunFinished {
                run_id: "habit_no_llm".to_string(),
            });
            return;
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

        let prior_len = prior_messages.len().saturating_sub(1);
        let skip = prior_len.saturating_sub(12);
        for msg in &prior_messages[skip..prior_len] {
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

        if let Err(err) = coach_runtime
            .start_turn(&mut session, last_user, &sink)
            .await
        {
            let _ = tx.send(AgUiEvent::RunError {
                run_id: "habit_err".to_string(),
                message: err.to_string(),
            });
        }
        sink.emit_snapshot();
    });

    let stream = UnboundedReceiverStream::new(rx).map(|ev| {
        let data = serde_json::to_string(&ev).unwrap_or_else(|_| "{}".to_string());
        Ok::<Event, Infallible>(Event::default().data(data))
    });
    Sse::new(stream)
        .keep_alive(KeepAlive::default())
        .into_response()
}
