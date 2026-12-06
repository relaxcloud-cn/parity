use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use axum::body::Body;
use axum::extract::{Path as AxumPath, State};
use axum::http::{HeaderValue, header};
use axum::response::Response;
use chrono::{DateTime, Utc};
use invoice_agent::agui::{AgUiEvent, EventSink};
use invoice_agent::runtime::AgentSession;
use serde_json::Value;
use tokio::sync::{broadcast, mpsc};
use tokio_stream::StreamExt;
use tokio_stream::wrappers::UnboundedReceiverStream;

use crate::web::batch::{snapshot_batch_invoices, snapshot_reimbursed_ledger, snapshot_sessions};
use crate::web::server::ServerState;
use crate::web::session::{
    RecordingSink, list_print_artifacts, persist_session, snapshot_memories,
};
use crate::web::usage::update_live_run_from_event;

const BROADCAST_CAPACITY: usize = 512;

#[derive(Debug)]
struct ActiveRunChannel {
    buffer: Vec<AgUiEvent>,
    tx: broadcast::Sender<AgUiEvent>,
    finished: bool,
}

/// 后端事件总线（Pub/Sub + 断点回放）：按 `thread_id` 管理正在运行的实时事件流，
/// 支持页面刷新、切换标签页或多窗口同时订阅同一批次的实时进度。
#[derive(Debug, Clone, Default)]
pub struct RunHub {
    channels: Arc<Mutex<HashMap<String, ActiveRunChannel>>>,
}

fn is_terminal_event(event: &AgUiEvent) -> bool {
    matches!(
        event,
        AgUiEvent::RunFinished { .. }
            | AgUiEvent::RunError { .. }
            | AgUiEvent::InteractiveCard { .. }
    )
}

impl RunHub {
    pub fn new() -> Self {
        Self::default()
    }

    /// 为指定批次开启一轮新的发布通道，并返回首个监听者的回放与实时接收端
    pub fn begin(&self, thread_id: &str) -> broadcast::Receiver<AgUiEvent> {
        let (tx, rx) = broadcast::channel(BROADCAST_CAPACITY);
        if let Ok(mut guard) = self.channels.lock() {
            guard.insert(
                thread_id.to_string(),
                ActiveRunChannel {
                    buffer: Vec::new(),
                    tx,
                    finished: false,
                },
            );
        }
        rx
    }

    /// 发布单个 AG-UI 事件：同步写入回放缓冲并广播给全部在线监听者
    pub fn publish(&self, thread_id: &str, event: AgUiEvent) {
        let terminal = is_terminal_event(&event);
        if let Ok(mut guard) = self.channels.lock()
            && let Some(ch) = guard.get_mut(thread_id)
        {
            ch.buffer.push(event.clone());
            let _ = ch.tx.send(event);
            if terminal {
                ch.finished = true;
            }
        }
    }

    /// 标记指定批次当前运行已结束并清理内存通道
    pub fn finish(&self, thread_id: &str) {
        if let Ok(mut guard) = self.channels.lock() {
            guard.remove(thread_id);
        }
    }

    /// 判断指定批次当前是否正在后台运行
    pub fn is_running(&self, thread_id: &str) -> bool {
        self.channels
            .lock()
            .ok()
            .and_then(|g| g.get(thread_id).map(|c| !c.finished))
            .unwrap_or(false)
    }

    /// 监听者订阅指定批次：原子获取已产生的历史回放事件 + 实时广播接收端（零事件丢失）
    pub fn subscribe(
        &self,
        thread_id: &str,
    ) -> Option<(Vec<AgUiEvent>, broadcast::Receiver<AgUiEvent>, bool)> {
        let guard = self.channels.lock().ok()?;
        let ch = guard.get(thread_id)?;
        Some((ch.buffer.clone(), ch.tx.subscribe(), ch.finished))
    }
}

/// 将回放缓冲 + 实时广播接收端拼装为标准 SSE 响应流
pub fn sse_from_broadcast(
    replay: Vec<AgUiEvent>,
    mut rx: broadcast::Receiver<AgUiEvent>,
    already_finished: bool,
) -> Response {
    let (tx, out_rx) = mpsc::unbounded_channel();
    tokio::spawn(async move {
        let mut saw_terminal = already_finished;
        for ev in replay {
            if is_terminal_event(&ev) {
                saw_terminal = true;
            }
            if tx.send(ev).is_err() {
                return;
            }
        }
        if saw_terminal {
            return;
        }
        loop {
            match rx.recv().await {
                Ok(ev) => {
                    let terminal = is_terminal_event(&ev);
                    if tx.send(ev).is_err() || terminal {
                        break;
                    }
                }
                Err(broadcast::error::RecvError::Lagged(_)) => {}
                Err(broadcast::error::RecvError::Closed) => break,
            }
        }
    });

    let stream = UnboundedReceiverStream::new(out_rx).map(|ev| {
        let json = serde_json::to_string(&ev).unwrap_or_else(|_| "{}".to_string());
        Ok::<_, std::io::Error>(format!("data: {json}\n\n"))
    });
    let mut resp = Response::new(Body::from_stream(stream));
    resp.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("text/event-stream; charset=utf-8"),
    );
    resp.headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-cache"));
    resp.headers_mut()
        .insert(header::CONNECTION, HeaderValue::from_static("keep-alive"));
    resp
}

/// `GET /api/sessions/{thread_id}/stream`：监听者订阅端点（先回放已产生事件，再实时续接广播）
pub async fn get_session_stream(
    State(state): State<ServerState>,
    AxumPath(thread_id): AxumPath<String>,
) -> Response {
    if let Some((replay, rx, finished)) = state.run_hub.subscribe(&thread_id) {
        return sse_from_broadcast(replay, rx, finished);
    }
    let (tx, rx) = broadcast::channel(4);
    drop(tx);
    sse_from_broadcast(
        vec![AgUiEvent::RunFinished {
            run_id: "idle".to_string(),
        }],
        rx,
        true,
    )
}

pub struct LiveRecordingSink {
    pub inner: RecordingSink,
    state: ServerState,
    thread_id: String,
}

impl LiveRecordingSink {
    fn publish_snapshot(&self) {
        let snapshot = AgUiEvent::StateSnapshot {
            snapshot: serde_json::json!({
                "invoices": snapshot_batch_invoices(&self.state.ledger, &self.thread_id),
                "reimbursedLedger": snapshot_reimbursed_ledger(&self.state.ledger),
                "memories": snapshot_memories(&self.state.ledger),
                "config": self.state.current_cfg(),
                "artifacts": list_print_artifacts(),
                "sessions": snapshot_sessions(&self.state.ledger),
            }),
        };
        self.state.run_hub.publish(&self.thread_id, snapshot);
    }
}

impl EventSink for LiveRecordingSink {
    fn emit(&self, event: AgUiEvent) {
        update_live_run_from_event(&self.state.live_run, &event);
        let is_terminal = is_terminal_event(&event);
        let is_tool_end = matches!(event, AgUiEvent::ToolCallEnd { .. });
        // 在终止事件（RunFinished / InteractiveCard）关闭 SSE 流之前先推一次最新账本快照，确保左右栏必定同步
        if is_terminal {
            self.publish_snapshot();
        }
        self.state.run_hub.publish(&self.thread_id, event.clone());
        self.inner.emit(event);
        // 每次工具完成也实时推送快照，让左侧票据状态随核验步骤实时变绿
        if is_tool_end {
            self.publish_snapshot();
        }
    }
}

pub fn make_hub_sink(
    state: &ServerState,
    thread_id: &str,
    timeline: Vec<Value>,
) -> LiveRecordingSink {
    let (dummy_tx, _dummy_rx) = mpsc::unbounded_channel();
    LiveRecordingSink {
        inner: RecordingSink::new(dummy_tx, timeline),
        state: state.clone(),
        thread_id: thread_id.to_string(),
    }
}

pub async fn commit_session_after_run(
    state: &ServerState,
    title: &str,
    created_at: DateTime<Utc>,
    session: AgentSession,
    timeline: Vec<Value>,
) {
    let thread_id = session.thread_id.clone();
    persist_session(&state.ledger, title, created_at, &session, &timeline);
    let mut active = state.active.lock().await;
    if active.session.thread_id == thread_id {
        active.session = session;
        active.timeline = timeline;
    }
    drop(active);
    state.run_hub.finish(&thread_id);
    // 旁路异步提炼报销习惯：独立上下文、不阻塞主会话、指纹未变时不重复消耗 Token
    crate::web::habit_agent::trigger_background_habit_distillation(state.clone(), false);
}
