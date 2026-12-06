use std::collections::HashSet;
use std::sync::{Arc, Mutex};

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use chrono::{DateTime, Utc};
use invoice_agent::runtime::AgentSession;
use invoice_agent::skills::{PromptCapabilities, build_progressive_system_prompt_with_caps};
use invoice_core::db::Ledger;
use invoice_core::model::{Invoice, InvoiceStatus};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::web_server::ServerState;
use crate::web_session::{
    InvoiceRowDto, default_batch_title, format_cents_yuan, persist_session, snapshot_memories,
};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionSummaryDto {
    pub thread_id: String,
    pub title: String,
    pub status: String,
    pub updated_at: DateTime<Utc>,
    pub invoice_count: usize,
    pub confirmed_count: usize,
    pub submitted_count: usize,
    pub total_amount_yuan: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReimbursedRecordDto {
    pub id: String,
    pub source: String,
    pub title: String,
    pub summary: String,
    pub amount_yuan: String,
    pub status: String,
    pub submitted_at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub invoice_number: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub batch_id: Option<String>,
}

fn to_invoice_row(inv: &Invoice) -> InvoiceRowDto {
    InvoiceRowDto {
        id: inv.id.to_string(),
        service_date: inv
            .effective_date()
            .map_or_else(|| "-".to_string(), |d| d.to_string()),
        vendor: inv.seller_name.clone(),
        description: inv.description.clone(),
        amount_yuan: format_cents_yuan(inv.amount_cents),
        category: inv.category,
        project_name: inv.project_name.clone(),
        status: inv.status,
        invoice_number: inv.invoice_number.clone(),
        has_itinerary: inv
            .taxi_meta
            .as_ref()
            .and_then(|m| m.itinerary_pdf_path.as_ref())
            .is_some(),
    }
}

/// 仅返回指定报销批次导入的所有票据（含本批次内待核验、已确认、疑似重复与已报销）
pub fn snapshot_batch_invoices(ledger: &Arc<Mutex<Ledger>>, batch_id: &str) -> Vec<InvoiceRowDto> {
    ledger
        .lock()
        .ok()
        .and_then(|g| g.list_invoices_by_batch(batch_id, None).ok())
        .map(|list| list.iter().map(to_invoice_row).collect())
        .unwrap_or_default()
}

/// 返回全局报销批次摘要列表（含各批次票据数与金额汇总）
pub fn snapshot_sessions(ledger: &Arc<Mutex<Ledger>>) -> Vec<SessionSummaryDto> {
    ledger
        .lock()
        .ok()
        .and_then(|g| g.list_workbench_sessions().ok())
        .map(|list| {
            list.into_iter()
                .map(|s| SessionSummaryDto {
                    thread_id: s.thread_id,
                    title: s.title,
                    status: s.status,
                    updated_at: s.updated_at,
                    invoice_count: s.invoice_count,
                    confirmed_count: s.confirmed_count,
                    submitted_count: s.submitted_count,
                    total_amount_yuan: format_cents_yuan(s.total_amount_cents),
                })
                .collect()
        })
        .unwrap_or_default()
}

/// 全局共享的「历史已报销台账」：汇总所有批次已提交（Submitted）票据 + 外部有效历史审批记录（不包含未报销票据）
pub fn snapshot_reimbursed_ledger(ledger: &Arc<Mutex<Ledger>>) -> Vec<ReimbursedRecordDto> {
    let Ok(guard) = ledger.lock() else {
        return Vec::new();
    };
    let submitted_invoices = guard
        .list_invoices(Some(InvoiceStatus::Submitted))
        .unwrap_or_default();
    let historical = guard.list_historical_approvals().unwrap_or_default();

    let mut records: Vec<(DateTime<Utc>, ReimbursedRecordDto)> = Vec::new();
    let mut seen_keys: HashSet<String> = HashSet::new();

    for inv in submitted_invoices {
        let manual_key = format!("manual:{}", inv.id);
        seen_keys.insert(manual_key);
        if let Some(inst) = &inv.approval_instance_id {
            seen_keys.insert(inst.clone());
        }
        records.push((
            inv.created_at,
            ReimbursedRecordDto {
                id: inv.id.to_string(),
                source: if inv.approval_instance_id.is_some() {
                    "feishu".to_string()
                } else {
                    "manual".to_string()
                },
                title: inv.seller_name.clone(),
                summary: format!(
                    "{} · {}",
                    inv.effective_date()
                        .map_or_else(|| "-".to_string(), |d| d.to_string()),
                    inv.description
                ),
                amount_yuan: format_cents_yuan(inv.amount_cents),
                status: "APPROVED".to_string(),
                submitted_at: inv.created_at.format("%Y-%m-%d").to_string(),
                invoice_number: inv.invoice_number.clone(),
                batch_id: inv.batch_id.clone(),
            },
        ));
    }

    for hist in historical {
        if !hist.is_active() || seen_keys.contains(&hist.instance_id) {
            continue;
        }
        seen_keys.insert(hist.instance_id.clone());
        records.push((
            hist.submitted_at,
            ReimbursedRecordDto {
                id: hist.instance_id,
                source: hist.provider,
                title: hist.title,
                summary: hist.summary,
                amount_yuan: format_cents_yuan(hist.amount_cents),
                status: hist.status,
                submitted_at: hist.submitted_at.format("%Y-%m-%d").to_string(),
                invoice_number: hist.invoice_number,
                batch_id: None,
            },
        ));
    }

    records.sort_by(|a, b| b.0.cmp(&a.0));
    records.into_iter().map(|(_, dto)| dto).collect()
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteSessionRequest {
    pub thread_id: String,
}

pub async fn post_delete_session(
    State(state): State<ServerState>,
    Json(req): Json<DeleteSessionRequest>,
) -> Result<Json<Value>, StatusCode> {
    let deleted = state
        .ledger
        .lock()
        .ok()
        .and_then(|g| g.delete_workbench_session(&req.thread_id).ok())
        .unwrap_or(false);
    if !deleted {
        return Err(StatusCode::NOT_FOUND);
    }

    let mut active = state.active.lock().await;
    if active.session.thread_id == req.thread_id {
        let next_rec = state
            .ledger
            .lock()
            .ok()
            .and_then(|g| g.get_latest_workbench_session().ok().flatten());
        if let Some(rec) = next_rec
            && let Ok(session) = serde_json::from_str::<AgentSession>(&rec.agent_session_json)
        {
            active.title = rec.title;
            active.created_at = rec.created_at;
            active.session = session;
            active.timeline = serde_json::from_str(&rec.timeline_json).unwrap_or_default();
        } else {
            let now = Utc::now();
            let title = default_batch_title();
            let memories = snapshot_memories(&state.ledger);
            let status = state.current_status();
            let caps = PromptCapabilities {
                has_feishu_mail: status.has_feishu_mail,
                has_feishu_approval: status.has_feishu_approval,
            };
            let session = AgentSession::new(
                build_progressive_system_prompt_with_caps(&memories, &state.skill_catalog, caps),
                12,
            );
            persist_session(&state.ledger, &title, now, &session, &[]);
            active.title = title;
            active.created_at = now;
            active.session = session;
            active.timeline = Vec::new();
        }
    }

    let thread_id = active.session.thread_id.clone();
    let title = active.title.clone();
    let timeline = active.timeline.clone();
    let usage = active.session.usage;
    drop(active);

    Ok(Json(json!({
        "ok": true,
        "sessions": snapshot_sessions(&state.ledger),
        "reimbursedLedger": snapshot_reimbursed_ledger(&state.ledger),
        "invoices": snapshot_batch_invoices(&state.ledger, &thread_id),
        "activeSession": {
            "threadId": thread_id,
            "title": title,
            "timeline": timeline,
            "usage": usage,
        },
    })))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenameSessionRequest {
    pub thread_id: String,
    pub title: String,
}

pub async fn post_rename_session(
    State(state): State<ServerState>,
    Json(req): Json<RenameSessionRequest>,
) -> Result<Json<Value>, StatusCode> {
    let trimmed = req.title.trim();
    if trimmed.is_empty() {
        return Err(StatusCode::BAD_REQUEST);
    }
    let updated = state
        .ledger
        .lock()
        .ok()
        .and_then(|g| {
            g.rename_workbench_session(&req.thread_id, trimmed, Utc::now())
                .ok()
        })
        .unwrap_or(false);
    if !updated {
        return Err(StatusCode::NOT_FOUND);
    }
    let mut active = state.active.lock().await;
    if active.session.thread_id == req.thread_id {
        active.title = trimmed.to_string();
    }
    Ok(Json(json!({
        "ok": true,
        "sessions": snapshot_sessions(&state.ledger),
    })))
}
