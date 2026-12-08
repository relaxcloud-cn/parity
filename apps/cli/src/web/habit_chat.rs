use std::collections::HashSet;
use std::convert::Infallible;
use std::sync::Arc;

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{IntoResponse, Response};
use chrono::Utc;
use invoice_agent::agui::{AgUiEvent, EventSink};
use invoice_agent::llm::Message;
use invoice_agent::runtime::{AgentRuntime, AgentSession};
use invoice_agent::tool::ToolRegistry;
use invoice_agent::tools::file_tools::InspectFileTool;
use invoice_agent::tools::habit_tools::ProposeHabitChangesTool;
use invoice_agent::tools::search_tools::WebSearchTool;
use invoice_core::model::MemoryEntry;
use serde::Deserialize;
use serde_json::{Value, json};
use tokio::sync::mpsc;
use tokio_stream::StreamExt;
use tokio_stream::wrappers::UnboundedReceiverStream;

use crate::web::server::ServerState;
use crate::web::session::snapshot_memories;
use crate::web::stream::{UploadedAttachment, build_prompt_with_attachments};

#[derive(Debug, Deserialize)]
pub struct HabitChatMessage {
    pub role: String,
    pub content: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FocusHabitContext {
    pub key: String,
    pub label: String,
    pub content: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HabitChatRequest {
    pub messages: Vec<HabitChatMessage>,
    #[serde(default)]
    pub focus_habit: Option<FocusHabitContext>,
    #[serde(default)]
    pub attachments: Vec<UploadedAttachment>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HabitChangeItem {
    pub op: String,
    pub key: String,
    #[serde(default)]
    pub content: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct ApplyHabitChangesRequest {
    pub changes: Vec<HabitChangeItem>,
}

struct HabitSseSink {
    tx: mpsc::UnboundedSender<AgUiEvent>,
    state: ServerState,
}

impl HabitSseSink {
    fn emit_snapshot(&self) {
        let (memories, suggestions) = snapshot_memories_and_suggestions(&self.state);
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
        let _ = self.tx.send(event);
    }
}

fn snapshot_memories_and_suggestions(state: &ServerState) -> (Vec<MemoryEntry>, Vec<Value>) {
    let memories = snapshot_memories(&state.ledger);
    let mem_keys: HashSet<&str> = memories.iter().map(|m| m.key.as_str()).collect();
    let suggestions: Vec<Value> = state
        .ledger
        .lock()
        .map_or_else(
            |_| Vec::new(),
            |g| g.list_pending_habit_suggestions().unwrap_or_default(),
        )
        .into_iter()
        .filter(|s| !mem_keys.contains(s.key.as_str()))
        .filter_map(|s| serde_json::to_value(s).ok())
        .collect();
    (memories, suggestions)
}

fn build_habit_coach_prompt(
    state: &ServerState,
    focus_habit: Option<&FocusHabitContext>,
) -> String {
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

    let focus_section = focus_habit.map_or_else(String::new, |fh| {
        format!(
            "\n## 当前用户选中的聚焦习惯（优先围绕此条提出变更提案）\n- key: `{}`\n- 名称: {}\n- 当前内容: {}\n",
            fh.key, fh.label, fh.content
        )
    });

    format!(
        "你是「报销习惯」页面的专属习惯调教助理（与工作台审票会话完全隔离，只负责帮用户梳理、调整报销习惯）。\n\
\n\
## 当前状态\n\
- 已记住的习惯：\n{mem_json}\n\
- 待确认的新发现：\n{sug_json}\n\
{focus_section}\n\
## 铁律（必须严格遵守）\n\
1. **所有增删改必须先出确认卡片，由用户勾选确认后再落库**：凡是准备新增、修改、拆分、删除习惯或忽略建议，一律调用 `propose_habit_changes` 生成变更提案卡片，让用户点击「确认应用」后再真正生效；严禁口头宣称“已经改好了”却不调工具。\n\
2. **按真实企业报销逻辑做「路线 × 时间段 × 工作日/周末」联合判定（严禁一刀切）**：\n\
   - 同一条「办公地/地铁接驳 ↔ 居住地」路线，**不能一刀切**写成“全部可报销”或“全部不可报销”！它是否算加班打车取决于**时间段**（如工作日 20:00/21:00 后、周末/法定节假日全天 → 加班打车可报销；非加班时段如早高峰/正常下班时段 → 标疑提醒确认）。若用户还没说明具体加班起算时间，提案里先写清楚时段条件并顺口问一句（比如“按晚上 20:00 还是 21:00 后算加班？”）。\n\
   - 「办公地 ↔ 客户写字楼」属于**市内因公外出 / 客户拜访**，工作时间即可报销，不受晚间加班时段限制。\n\
   - 异地出差地的交通/住宿/餐费属于**差旅报销**，绑定出差地与客户/项目，不受加班时段限制。\n\
3. **一条习惯只管一件事（原子化拆分）**：不要把「客户拜访」「加班打车」「异地出差」等不同业务场景揉成一条大杂烩；按场景拆成清晰条目（`client_visit_*`、`overtime_taxi_window`、`travel_*`、`home_city`、`office_location`、`home_location`、`dining_invoice_policy`）。\n\
4. **查证陌生写字楼/企业**：用户提到不熟悉的写字楼、园区或公司名时，可调用 `web_search`（只传公开地标名）确认所在城市与企业归属。\n\
5. **回复简洁自然，严禁泄露内部英文 key 或工具名**。"
    )
}

fn emit_no_llm_notice(tx: &mpsc::UnboundedSender<AgUiEvent>, sink: &HabitSseSink) {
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
}

async fn run_habit_chat_turn(
    state: ServerState,
    tx: mpsc::UnboundedSender<AgUiEvent>,
    prior_messages: Vec<HabitChatMessage>,
    focus_habit: Option<FocusHabitContext>,
    attachments: Vec<UploadedAttachment>,
    last_user: String,
) {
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
        emit_no_llm_notice(&tx, &sink);
        return;
    };

    let mut registry = ToolRegistry::new();
    registry.register(Arc::new(ProposeHabitChangesTool::new()));
    registry.register(Arc::new(WebSearchTool::new()));
    registry.register(Arc::new(InspectFileTool::new(state.current_cfg())));

    let coach_runtime = AgentRuntime::new(llm, registry);
    let mut session = AgentSession::new(build_habit_coach_prompt(&state, focus_habit.as_ref()), 6);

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

    let vision_unsupported = state.current_status().vision_support == "unsupported";
    let (prompt, image_paths) = build_prompt_with_attachments(
        &last_user,
        &attachments,
        vision_unsupported,
        &state.ocr_engine,
    )
    .await;

    let started_at = Utc::now();
    let res = coach_runtime
        .start_turn_with_images(&mut session, prompt, image_paths, &sink)
        .await;
    crate::web::usage::record_state_agent_run(
        &state,
        "habit_coach",
        res.is_ok(),
        &session,
        started_at,
    );
    if let Err(err) = res {
        let _ = tx.send(AgUiEvent::RunError {
            run_id: "habit_err".to_string(),
            message: err.to_string(),
        });
    }
    sink.emit_snapshot();
}

/// `POST /api/memories/chat`：报销习惯页专属独立 Agent 流式 SSE 对话（不污染工作台主上下文）
pub async fn post_habit_chat(
    State(state): State<ServerState>,
    Json(req): Json<HabitChatRequest>,
) -> Response {
    let last_user_text = req
        .messages
        .iter()
        .rev()
        .find(|m| m.role == "user" && !m.content.trim().is_empty())
        .map(|m| m.content.trim().to_string())
        .or_else(|| {
            (!req.attachments.is_empty()).then(|| {
                "请仔细阅读我上传的图片或文件，帮我提炼、补充或调整对应的报销记忆规则。".to_string()
            })
        });
    let Some(last_user) = last_user_text else {
        return (StatusCode::BAD_REQUEST, "empty message").into_response();
    };

    let (tx, rx) = mpsc::unbounded_channel::<AgUiEvent>();
    tokio::spawn(run_habit_chat_turn(
        state,
        tx,
        req.messages,
        req.focus_habit,
        req.attachments,
        last_user,
    ));

    let stream = UnboundedReceiverStream::new(rx).map(|ev| {
        let data = serde_json::to_string(&ev).unwrap_or_else(|_| "{}".to_string());
        Ok::<Event, Infallible>(Event::default().data(data))
    });
    Sse::new(stream)
        .keep_alive(KeepAlive::default())
        .into_response()
}

/// `POST /api/memories/apply-changes`：仅在用户点击确认卡片后批量应用勾选的报销习惯变更
pub async fn post_apply_habit_changes(
    State(state): State<ServerState>,
    Json(req): Json<ApplyHabitChangesRequest>,
) -> Result<Json<Value>, StatusCode> {
    let now = Utc::now();
    {
        let guard = state
            .ledger
            .lock()
            .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
        for item in &req.changes {
            let key = item.key.trim();
            if key.is_empty() {
                continue;
            }
            match item.op.as_str() {
                "upsert" => {
                    if let Some(content) = item.content.as_deref().map(str::trim)
                        && !content.is_empty()
                    {
                        let _ = guard.upsert_memory(&MemoryEntry {
                            key: key.to_string(),
                            content: content.to_string(),
                            updated_at: now,
                        });
                        let _ = guard.set_habit_suggestion_status(key, "accepted");
                    }
                }
                "delete" => {
                    let _ = guard.delete_memory(key);
                }
                "dismiss_suggestion" => {
                    let _ = guard.set_habit_suggestion_status(key, "dismissed");
                }
                _ => {}
            }
        }
    }

    let (memories, suggestions) = snapshot_memories_and_suggestions(&state);
    Ok(Json(json!({
        "memories": memories,
        "suggestions": suggestions,
    })))
}
