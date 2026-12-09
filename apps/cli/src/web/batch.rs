use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::{Arc, Mutex};

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use chrono::{DateTime, Utc};
use invoice_agent::runtime::AgentSession;
use invoice_agent::skills::PromptCapabilities;
use invoice_core::db::Ledger;
use invoice_core::dedup::reconcile_invoices;
use invoice_core::model::{HistoricalApproval, Invoice, InvoiceCategory, InvoiceStatus};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::web::server::ServerState;
use crate::web::session::{
    InvoiceRowDto, default_batch_title, format_cents_yuan, persist_session, snapshot_memories,
};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionSummaryDto {
    pub thread_id: String,
    pub title: String,
    pub status: String,
    pub updated_at: DateTime<Utc>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub settled_at: Option<String>,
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
    pub service_date: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub category: Option<InvoiceCategory>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub project_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub invoice_number: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub batch_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub batch_title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file_url: Option<String>,
}

fn resolve_viewable_file_url(raw_path: &str) -> Option<String> {
    let rel = raw_path.trim().trim_start_matches("./").replace('\\', "/");
    if !(rel.starts_with("data/attachments/") || rel.starts_with("data/uploads/")) {
        return None;
    }
    let path = Path::new(&rel);
    if path
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("ofd"))
    {
        let sibling_pdf = path.with_extension("pdf");
        if sibling_pdf.is_file() {
            return Some(format!("/api/artifacts/{}", sibling_pdf.display()));
        }
    }
    path.is_file().then(|| format!("/api/artifacts/{rel}"))
}

fn to_invoice_row(inv: &Invoice) -> InvoiceRowDto {
    let sub = inv.substitute_meta.as_ref();
    InvoiceRowDto {
        id: inv.id.to_string(),
        service_date: inv
            .effective_date()
            .map_or_else(|| "-".to_string(), |d| d.to_string()),
        vendor: inv.seller_name.clone(),
        description: inv.description.clone(),
        amount_yuan: format_cents_yuan(inv.amount_cents),
        category: inv.category,
        expense_type: inv.expense_type.clone(),
        project_name: inv.project_name.clone(),
        status: inv.status,
        invoice_number: inv.invoice_number.clone(),
        has_itinerary: inv
            .taxi_meta
            .as_ref()
            .and_then(|m| m.itinerary_pdf_path.as_ref())
            .is_some(),
        extra_attachment_count: inv.extra_attachments.len(),
        role: inv.role,
        ticket_face_yuan: sub.and_then(|m| m.ticket_face_cents).map(format_cents_yuan),
        actual_paid_yuan: sub.and_then(|m| m.actual_paid_cents).map(format_cents_yuan),
        substitute_amount_mode: sub.map(|m| m.amount_mode),
        substitute_linked: sub.is_some_and(|m| !m.target_expense_ids.is_empty()),
        source_url: inv.cloud_download_url(),
        has_original_file: inv.has_original_file(),
        approval_instance_id: inv.approval_instance_id.clone(),
    }
}

/// 返回指定报销批次的票据，并在读时确定性复核全局已报销底库（防止跨批次后标已报销漏拦）
pub fn snapshot_batch_invoices(ledger: &Arc<Mutex<Ledger>>, batch_id: &str) -> Vec<InvoiceRowDto> {
    let Ok(guard) = ledger.lock() else {
        return Vec::new();
    };
    let Ok(list) = guard.list_invoices_by_batch(batch_id, None) else {
        return Vec::new();
    };
    let mut history = guard.list_historical_approvals().unwrap_or_default();
    if let Ok(submitted) = guard.list_invoices(Some(InvoiceStatus::Submitted)) {
        for sub in submitted {
            if sub.batch_id.as_deref() == Some(batch_id) {
                continue;
            }
            let inst_id = sub
                .approval_instance_id
                .clone()
                .unwrap_or_else(|| format!("reimbursed:{}", sub.id));
            if !history.iter().any(|h| h.instance_id == inst_id) {
                history.push(HistoricalApproval {
                    instance_id: inst_id,
                    provider: "reimbursed_ledger".to_string(),
                    title: format!("已报销台账 · {}", sub.seller_name),
                    status: "APPROVED".to_string(),
                    submitted_at: sub.created_at,
                    amount_cents: sub.amount_cents,
                    invoice_number: sub.invoice_number.clone(),
                    business_fingerprint: Some(sub.business_fingerprint.clone()),
                    summary: sub.description.clone(),
                });
            }
        }
    }
    let dup_ids: HashSet<String> = reconcile_invoices(&list, &history)
        .into_iter()
        .map(|m| m.invoice_id.to_string())
        .collect();

    let now = Utc::now();
    list.iter()
        .map(|inv| {
            let mut dto = to_invoice_row(inv);
            if matches!(
                inv.status,
                InvoiceStatus::Pending | InvoiceStatus::NeedsInput | InvoiceStatus::Confirmed
            ) && dup_ids.contains(&dto.id)
                && !guard
                    .has_event(&dto.id, "duplicate_override_confirmed")
                    .unwrap_or(false)
            {
                dto.status = InvoiceStatus::DuplicateSuspected;
                let mut downgraded = inv.clone();
                downgraded.status = InvoiceStatus::DuplicateSuspected;
                let _ = guard.upsert_invoice(&downgraded, now);
            }
            dto
        })
        .collect()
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
                    settled_at: s.settled_at.map(|dt| dt.format("%Y-%m-%d").to_string()),
                    invoice_count: s.invoice_count,
                    confirmed_count: s.confirmed_count,
                    submitted_count: s.submitted_count,
                    total_amount_yuan: format_cents_yuan(s.total_amount_cents),
                })
                .collect()
        })
        .unwrap_or_default()
}

fn submitted_invoice_to_reimbursed_dto(
    inv: &Invoice,
    batch_titles: &HashMap<String, String>,
    batch_settled: &HashMap<String, bool>,
    hist_status: &HashMap<String, String>,
) -> ReimbursedRecordDto {
    let batch_title = inv
        .batch_id
        .as_ref()
        .and_then(|bid| batch_titles.get(bid).cloned());
    let in_flight =
        crate::web::ledger_stats::is_submitted_invoice_in_flight(inv, batch_settled, hist_status);
    ReimbursedRecordDto {
        id: inv.id.to_string(),
        source: if inv.approval_instance_id.is_some() {
            "feishu".to_string()
        } else {
            "manual".to_string()
        },
        title: inv.seller_name.clone(),
        summary: inv.description.clone(),
        amount_yuan: format_cents_yuan(inv.amount_cents),
        status: if in_flight { "PENDING" } else { "APPROVED" }.to_string(),
        submitted_at: inv.created_at.format("%Y-%m-%d").to_string(),
        service_date: inv.effective_date().map(|d| d.to_string()),
        category: Some(inv.category),
        project_name: inv.project_name.clone(),
        invoice_number: inv.invoice_number.clone(),
        batch_id: inv.batch_id.clone(),
        batch_title,
        file_url: resolve_viewable_file_url(&inv.file_path),
    }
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
    let sessions = guard.list_workbench_sessions().unwrap_or_default();
    let batch_titles: HashMap<String, String> = sessions
        .iter()
        .map(|s| (s.thread_id.clone(), s.title.clone()))
        .collect();
    let batch_settled: HashMap<String, bool> = sessions
        .into_iter()
        .map(|s| (s.thread_id, s.settled_at.is_some()))
        .collect();
    let hist_status: HashMap<String, String> = historical
        .iter()
        .map(|h| (h.instance_id.clone(), h.status.clone()))
        .collect();

    let mut records: Vec<(DateTime<Utc>, ReimbursedRecordDto)> = Vec::new();
    let mut seen_keys: HashSet<String> = HashSet::new();

    for inv in submitted_invoices {
        seen_keys.insert(format!("manual:{}", inv.id));
        if let Some(inst) = &inv.approval_instance_id {
            seen_keys.insert(inst.clone());
        }
        let dto =
            submitted_invoice_to_reimbursed_dto(&inv, &batch_titles, &batch_settled, &hist_status);
        records.push((inv.created_at, dto));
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
                service_date: None,
                category: None,
                project_name: None,
                invoice_number: hist.invoice_number,
                batch_id: None,
                batch_title: None,
                file_url: None,
            },
        ));
    }

    records.sort_by(|a, b| b.0.cmp(&a.0));
    records.into_iter().map(|(_, dto)| dto).collect()
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettleSessionRequest {
    pub thread_id: String,
    pub settled: bool,
}

pub async fn post_settle_session(
    State(state): State<ServerState>,
    Json(req): Json<SettleSessionRequest>,
) -> Result<Json<Value>, StatusCode> {
    let ok = state
        .ledger
        .lock()
        .ok()
        .and_then(|g| {
            g.set_workbench_session_settled(&req.thread_id, req.settled, Utc::now())
                .ok()
        })
        .unwrap_or(false);
    if !ok {
        return Err(StatusCode::NOT_FOUND);
    }
    if req.settled {
        crate::web::habit_agent::trigger_background_habit_distillation(
            state.clone(),
            crate::web::habit_agent::HabitDistillTrigger::Milestone,
        );
    }
    Ok(Json(json!({
        "ok": true,
        "sessions": snapshot_sessions(&state.ledger),
    })))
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
            let cfg = state.current_cfg();
            let status = state.current_status();
            let caps = PromptCapabilities {
                has_feishu_mail: status.has_mail_source,
                has_feishu_approval: status.has_feishu_approval,
                enable_substitute_invoices: cfg.workflow.enable_substitute_invoices,
                need_paper_sheet: cfg.workflow.need_paper_sheet,
            };
            let session = AgentSession::new(
                crate::agents::build_reimbursement_agent_prompt(
                    &memories,
                    &state.skill_catalog,
                    caps,
                ),
                crate::agents::MAIN_AGENT_MAX_STEPS,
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
pub struct FxConvertRequest {
    pub currency: String,
    pub amount: String,
    #[serde(default)]
    pub date: Option<String>,
    #[serde(default)]
    pub override_rate: Option<String>,
    #[serde(default)]
    pub force_refresh: bool,
}

pub async fn post_fx_convert(
    State(state): State<ServerState>,
    Json(req): Json<FxConvertRequest>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let res = invoice_agent::tools::fx_tools::convert_foreign_amount(
        &state.ledger,
        &req.currency,
        &req.amount,
        req.date.as_deref(),
        req.override_rate.as_deref(),
        req.force_refresh,
    )
    .await
    .map_err(|msg| (StatusCode::BAD_REQUEST, Json(json!({ "error": msg }))))?;

    serde_json::to_value(res).map(Json).map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": e.to_string() })),
        )
    })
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
