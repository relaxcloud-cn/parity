use std::convert::Infallible;

use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{IntoResponse, Response};
use invoice_agent::agui::{AgUiEvent, EventSink};
use invoice_agent::llm::Message;
use invoice_agent::runtime::AgentSession;
use serde::Deserialize;
use serde_json::Value;
use tokio::sync::mpsc;
use tokio_stream::StreamExt;
use tokio_stream::wrappers::UnboundedReceiverStream;

#[derive(Debug, Deserialize)]
pub struct ChatHistoryMessage {
    pub role: String,
    pub content: String,
}

pub struct ChannelSseSink(pub mpsc::UnboundedSender<AgUiEvent>);

impl EventSink for ChannelSseSink {
    fn emit(&self, event: AgUiEvent) {
        let _ = self.0.send(event);
    }
}

pub fn push_recent_history(
    session: &mut AgentSession,
    messages: &[ChatHistoryMessage],
    max_keep: usize,
) {
    let prior_len = messages.len().saturating_sub(1);
    let skip = prior_len.saturating_sub(max_keep);
    for msg in &messages[skip..prior_len] {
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
}

pub fn emit_no_llm_notice(
    tx: &mpsc::UnboundedSender<AgUiEvent>,
    id: &str,
    notice: &str,
    snapshot: Value,
) {
    let msg_id = id.to_string();
    let _ = tx.send(AgUiEvent::TextMessageStart {
        message_id: msg_id.clone(),
        role: "assistant".to_string(),
    });
    let _ = tx.send(AgUiEvent::TextMessageContent {
        message_id: msg_id.clone(),
        delta: notice.to_string(),
    });
    let _ = tx.send(AgUiEvent::TextMessageEnd { message_id: msg_id });
    let _ = tx.send(AgUiEvent::StateSnapshot { snapshot });
    let _ = tx.send(AgUiEvent::RunFinished {
        run_id: id.to_string(),
    });
}

pub fn agui_sse_response(rx: mpsc::UnboundedReceiver<AgUiEvent>) -> Response {
    let stream = UnboundedReceiverStream::new(rx).map(|ev| {
        let data = serde_json::to_string(&ev).unwrap_or_else(|_| "{}".to_string());
        Ok::<Event, Infallible>(Event::default().data(data))
    });
    Sse::new(stream)
        .keep_alive(KeepAlive::default())
        .into_response()
}
