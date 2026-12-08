use axum::extract::State;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use chrono::{Datelike, Utc};
use invoice_agent::runtime::AgentSession;
use invoice_core::db::INBOX_BATCH_ID;
use serde::Deserialize;
use serde_json::{Value, json};
use uuid::Uuid;

use crate::web::batch::{snapshot_batch_invoices, snapshot_sessions};
use crate::web::inbox_chat::post_inbox_chat;
use crate::web::server::ServerState;
use crate::web::session::{format_cents_yuan, persist_session};

pub fn inbox_router() -> Router<ServerState> {
    Router::new()
        .route("/api/inbox", get(get_inbox))
        .route("/api/inbox/promote", post(post_inbox_promote))
        .route("/api/inbox/return", post(post_inbox_return))
        .route("/api/inbox/delete", post(post_inbox_delete))
        .route("/api/inbox/chat", post(post_inbox_chat))
}

fn json_error(status: StatusCode, msg: impl Into<String>) -> Response {
    (status, Json(json!({ "error": msg.into() }))).into_response()
}

fn parse_uuids(raw_ids: &[String]) -> Vec<Uuid> {
    raw_ids
        .iter()
        .filter_map(|s| Uuid::parse_str(s.trim()).ok())
        .collect()
}

fn inbox_summary_json(state: &ServerState) -> Value {
    let invoices = snapshot_batch_invoices(&state.ledger, INBOX_BATCH_ID);
    let total_cents: i64 = state
        .ledger
        .lock()
        .ok()
        .and_then(|g| g.list_invoices_by_batch(INBOX_BATCH_ID, None).ok())
        .map_or(0, |list| list.iter().map(|i| i.amount_cents).sum());
    json!({
        "ok": true,
        "count": invoices.len(),
        "totalYuan": format_cents_yuan(total_cents),
        "invoices": invoices,
    })
}

pub async fn get_inbox(State(state): State<ServerState>) -> Response {
    Json(inbox_summary_json(&state)).into_response()
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InboxPromoteRequest {
    #[serde(default)]
    pub invoice_ids: Vec<String>,
    #[serde(default)]
    pub target_thread_id: Option<String>,
    #[serde(default)]
    pub new_batch_title: Option<String>,
}

/// 将待报销票夹中选中的票据移入现有批次，或一键新建报销批次并切入工作台
pub async fn post_inbox_promote(
    State(state): State<ServerState>,
    Json(req): Json<InboxPromoteRequest>,
) -> Response {
    let ids = parse_uuids(&req.invoice_ids);
    if ids.is_empty() {
        return json_error(StatusCode::BAD_REQUEST, "请至少选择一张票夹中的票据");
    }
    let now = Utc::now();
    let existing_target = req
        .target_thread_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string);

    let (target_thread_id, created_new) = if let Some(tid) = existing_target {
        (tid, false)
    } else {
        let title = req
            .new_batch_title
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map_or_else(
                || format!("{}年{:02}月报销核验", now.year(), now.month()),
                ToString::to_string,
            );
        let session = AgentSession::new(
            state.build_current_system_prompt(),
            crate::agents::MAIN_AGENT_MAX_STEPS,
        );
        let tid = session.thread_id.clone();
        let timeline: Vec<Value> = Vec::new();
        persist_session(&state.ledger, &title, now, &session, &timeline);
        let mut active = state.active.lock().await;
        active.title = title;
        active.created_at = now;
        active.session = session;
        active.timeline = timeline;
        (tid, true)
    };

    let moved = match state.ledger.lock() {
        Ok(guard) => guard
            .move_invoices_to_batch(&ids, &target_thread_id, now)
            .unwrap_or(0),
        Err(_) => return json_error(StatusCode::INTERNAL_SERVER_ERROR, "ledger lock poisoned"),
    };

    let active_thread = state.active.lock().await.session.thread_id.clone();
    Json(json!({
        "ok": true,
        "threadId": target_thread_id,
        "createdNew": created_new,
        "movedCount": moved,
        "inboxInvoices": snapshot_batch_invoices(&state.ledger, INBOX_BATCH_ID),
        "invoices": snapshot_batch_invoices(&state.ledger, &active_thread),
        "sessions": snapshot_sessions(&state.ledger),
    }))
    .into_response()
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InboxReturnRequest {
    #[serde(default)]
    pub invoice_ids: Vec<String>,
}

/// 将工作区中尚未提交审批的票据退回「待报销票夹」，留待下月报销
pub async fn post_inbox_return(
    State(state): State<ServerState>,
    Json(req): Json<InboxReturnRequest>,
) -> Response {
    let ids = parse_uuids(&req.invoice_ids);
    if ids.is_empty() {
        return json_error(StatusCode::BAD_REQUEST, "未指定要放回票夹的票据");
    }
    let now = Utc::now();
    let moved = match state.ledger.lock() {
        Ok(guard) => guard
            .move_invoices_to_batch(&ids, INBOX_BATCH_ID, now)
            .unwrap_or(0),
        Err(_) => return json_error(StatusCode::INTERNAL_SERVER_ERROR, "ledger lock poisoned"),
    };
    let active_thread = state.active.lock().await.session.thread_id.clone();
    Json(json!({
        "ok": true,
        "movedCount": moved,
        "inboxInvoices": snapshot_batch_invoices(&state.ledger, INBOX_BATCH_ID),
        "invoices": snapshot_batch_invoices(&state.ledger, &active_thread),
        "sessions": snapshot_sessions(&state.ledger),
    }))
    .into_response()
}

/// 删除待报销票夹中误上传或无需报销的票据
pub async fn post_inbox_delete(
    State(state): State<ServerState>,
    Json(req): Json<InboxReturnRequest>,
) -> Response {
    let ids = parse_uuids(&req.invoice_ids);
    if ids.is_empty() {
        return json_error(StatusCode::BAD_REQUEST, "未指定要删除的票据");
    }
    let deleted = match state.ledger.lock() {
        Ok(guard) => guard.delete_inbox_invoices(&ids).unwrap_or(0),
        Err(_) => return json_error(StatusCode::INTERNAL_SERVER_ERROR, "ledger lock poisoned"),
    };
    Json(json!({
        "ok": true,
        "deletedCount": deleted,
        "inboxInvoices": snapshot_batch_invoices(&state.ledger, INBOX_BATCH_ID),
    }))
    .into_response()
}
