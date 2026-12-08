use std::path::Path;

use axum::extract::State;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use chrono::Utc;
use invoice_connector_feishu::approval::build_approval_preview_fields;
use invoice_core::fingerprint::format_yuan_cents;
use invoice_core::model::{ApprovalProvider, HistoricalApproval, Invoice, InvoiceStatus};
use serde::Deserialize;
use serde_json::{Value, json};
use uuid::Uuid;

use crate::connectors::{build_approval_provider, build_connectors};
use crate::feishu_cli::env_or_dotenv;
use crate::web::batch::{snapshot_batch_invoices, snapshot_reimbursed_ledger, snapshot_sessions};
use crate::web::server::ServerState;
use crate::web::settings_api::get_feishu_approval_templates;

/// 通用连接器与审批路由（同时保留 `/api/feishu/approvals/*` 兼容别名）
pub fn approval_router() -> Router<ServerState> {
    Router::new()
        .route("/api/connectors", get(get_connectors))
        .route(
            "/api/approvals/templates",
            get(get_feishu_approval_templates),
        )
        .route("/api/approvals/sync", post(post_sync_feishu_approvals))
        .route("/api/approvals/preview", post(post_preview_feishu_approval))
        .route("/api/approvals/submit", post(post_submit_feishu_approval))
        .route("/api/approvals/reopen", post(post_reopen_feishu_approval))
        .route(
            "/api/feishu/approvals/templates",
            get(get_feishu_approval_templates),
        )
        .route(
            "/api/feishu/approvals/sync",
            post(post_sync_feishu_approvals),
        )
        .route(
            "/api/feishu/approvals/preview",
            post(post_preview_feishu_approval),
        )
        .route(
            "/api/feishu/approvals/submit",
            post(post_submit_feishu_approval),
        )
        .route(
            "/api/feishu/approvals/reopen",
            post(post_reopen_feishu_approval),
        )
}

fn provider_id_of(provider: &dyn ApprovalProvider) -> &'static str {
    let raw = provider.name();
    if raw.contains("feishu") {
        "feishu"
    } else {
        raw
    }
}

fn json_error(status: StatusCode, msg: impl Into<String>) -> Response {
    (status, Json(json!({ "error": msg.into() }))).into_response()
}

async fn get_connectors(State(state): State<ServerState>) -> Response {
    let dotenv = state.dotenv.read().map(|d| d.clone()).unwrap_or_default();
    let cfg = state.current_cfg();
    let bundle = build_connectors(&dotenv, &state.feishu_token_path, &cfg);
    Json(json!({
        "ok": true,
        "approvalProvider": bundle.approval_provider_id,
        "mailSourceCount": bundle.mail_sources.len(),
        "connectors": bundle.descriptors,
    }))
    .into_response()
}

fn current_approval_provider(state: &ServerState) -> Option<std::sync::Arc<dyn ApprovalProvider>> {
    let dotenv = state.dotenv.read().ok()?.clone();
    let cfg = state.current_cfg();
    build_approval_provider(&dotenv, &state.feishu_token_path, &cfg)
}

/// 同步外部历史报销审批到本地 `SQLite` 防重台账（可在绑定模板后自动调用，也可手动触发）
pub async fn sync_feishu_approvals_into_ledger(state: &ServerState) -> Result<usize, String> {
    let Some(provider) = current_approval_provider(state) else {
        return Err("尚未绑定外部审批模板或未完成审批连接器授权".to_string());
    };
    let fetched = provider
        .fetch_historical_approvals()
        .await
        .map_err(|e| format!("拉取历史审批失败：{e}"))?;
    let now = Utc::now();
    let guard = state
        .ledger
        .lock()
        .map_err(|_| "ledger lock poisoned".to_string())?;
    for item in &fetched {
        let _ = guard.upsert_historical_approval(item);
    }
    let cursor_key = format!("approval_history:{}", provider.name());
    let _ = guard.set_sync_cursor(&cursor_key, &now.to_rfc3339(), now);
    Ok(fetched.len())
}

pub async fn post_sync_feishu_approvals(State(state): State<ServerState>) -> Response {
    match sync_feishu_approvals_into_ledger(&state).await {
        Ok(count) => {
            if count > 0 {
                crate::web::habit_agent::trigger_background_habit_distillation(
                    state.clone(),
                    crate::web::habit_agent::HabitDistillTrigger::Milestone,
                );
            }
            Json(json!({
                "ok": true,
                "syncedCount": count,
                "reimbursedLedger": snapshot_reimbursed_ledger(&state.ledger),
            }))
            .into_response()
        }
        Err(msg) => json_error(StatusCode::BAD_REQUEST, msg),
    }
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApprovalPreviewRequest {
    #[serde(default)]
    pub invoice_ids: Vec<String>,
}

fn resolve_target_invoices(
    state: &ServerState,
    thread_id: &str,
    requested_ids: &[String],
) -> Result<Vec<Invoice>, String> {
    let guard = state
        .ledger
        .lock()
        .map_err(|_| "ledger lock poisoned".to_string())?;
    let batch_invoices = guard
        .list_invoices_by_batch(thread_id, Some(InvoiceStatus::Confirmed))
        .map_err(|e| e.to_string())?;
    if requested_ids.is_empty() {
        return Ok(batch_invoices);
    }
    Ok(batch_invoices
        .into_iter()
        .filter(|inv| requested_ids.iter().any(|id| id == &inv.id.to_string()))
        .collect())
}

/// 结合公司真实飞书审批模板生成提交前预览（控件值 + 附件列表 + 精确汇总）
pub async fn post_preview_feishu_approval(
    State(state): State<ServerState>,
    body: Option<Json<ApprovalPreviewRequest>>,
) -> Response {
    let req = body.map(|Json(b)| b).unwrap_or_default();
    let thread_id = state.active.lock().await.session.thread_id.clone();
    let invoices = match resolve_target_invoices(&state, &thread_id, &req.invoice_ids) {
        Ok(list) if !list.is_empty() => list,
        Ok(_) => return json_error(StatusCode::BAD_REQUEST, "当前批次暂无可报销的已确认票据"),
        Err(msg) => return json_error(StatusCode::INTERNAL_SERVER_ERROR, msg),
    };

    let approval_code = state
        .dotenv
        .read()
        .ok()
        .and_then(|d| env_or_dotenv(&d, "FEISHU_APPROVAL_CODE"))
        .unwrap_or_default();

    let provider = current_approval_provider(&state);
    let provider_id = provider.as_deref().map(provider_id_of);
    let schema = match &provider {
        Some(p) => p.fetch_approval_schema().await.ok().flatten(),
        None => None,
    };
    let approval_name = schema
        .as_ref()
        .map(|s| s.approval_name.clone())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "费用报销审批".to_string());
    let schema_form_json = schema.as_ref().map(|s| s.form_json.as_str());

    let attachments: Vec<Value> = invoices
        .iter()
        .map(|inv| {
            let trimmed = inv.file_path.trim();
            let path = Path::new(trimmed);
            let exists = !trimmed.is_empty() && path.is_file();
            let file_name = path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("未关联原件")
                .to_string();
            json!({
                "invoiceId": inv.id.to_string(),
                "vendor": inv.seller_name,
                "amountYuan": format_yuan_cents(inv.amount_cents),
                "fileName": file_name,
                "exists": exists,
            })
        })
        .collect();

    let preview_file_names: Vec<String> = attachments
        .iter()
        .filter(|a| a["exists"].as_bool() == Some(true))
        .filter_map(|a| a["fileName"].as_str().map(ToString::to_string))
        .collect();

    let fields = build_approval_preview_fields(schema_form_json, &invoices, &preview_file_names);
    let total_cents: i64 = invoices.iter().map(|i| i.amount_cents).sum();

    let has_connector = provider.is_some();
    Json(json!({
        "ok": true,
        "provider": provider_id,
        "hasApprovalConnector": has_connector,
        "hasFeishuApproval": has_connector,
        "approvalCode": approval_code,
        "approvalName": approval_name,
        "invoiceCount": invoices.len(),
        "totalYuan": format_yuan_cents(total_cents),
        "invoiceIds": invoices.iter().map(|i| i.id.to_string()).collect::<Vec<_>>(),
        "fields": fields,
        "attachments": attachments,
    }))
    .into_response()
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApprovalSubmitRequest {
    pub invoice_ids: Vec<String>,
    #[serde(default)]
    pub form_json: Option<String>,
}

/// 经用户在预览弹窗二次确认后，真正向飞书提交审批并同步更新本地批次与报销台账
pub async fn post_submit_feishu_approval(
    State(state): State<ServerState>,
    Json(req): Json<ApprovalSubmitRequest>,
) -> Response {
    let Some(provider) = current_approval_provider(&state) else {
        return json_error(
            StatusCode::BAD_REQUEST,
            "尚未绑定外部审批模板，请先在「偏好设置 → 连接与集成」中配置审批连接器",
        );
    };
    let provider_id = provider_id_of(provider.as_ref());
    let thread_id = state.active.lock().await.session.thread_id.clone();
    let mut invoices = match resolve_target_invoices(&state, &thread_id, &req.invoice_ids) {
        Ok(list) if !list.is_empty() => list,
        Ok(_) => return json_error(StatusCode::BAD_REQUEST, "未找到可提交的已确认票据"),
        Err(msg) => return json_error(StatusCode::INTERNAL_SERVER_ERROR, msg),
    };

    let instance_code = match provider
        .submit_batch_approval(&invoices, req.form_json.as_deref(), false)
        .await
    {
        Ok(code) => code,
        Err(err) => {
            return json_error(StatusCode::BAD_GATEWAY, format!("提交在线审批失败：{err}"));
        }
    };

    let now = Utc::now();
    let total_cents: i64 = invoices.iter().map(|i| i.amount_cents).sum();
    if let Ok(guard) = state.ledger.lock() {
        for inv in &mut invoices {
            inv.status = InvoiceStatus::Submitted;
            inv.approval_instance_id = Some(instance_code.clone());
            let _ = guard.upsert_invoice(inv, now);
        }
        let summary = invoices
            .iter()
            .map(|i| i.description.as_str())
            .collect::<Vec<_>>()
            .join("；");
        let _ = guard.upsert_historical_approval(&HistoricalApproval {
            instance_id: instance_code.clone(),
            provider: provider_id.to_string(),
            title: format!("在线报销审批（共 {} 笔）", invoices.len()),
            status: "PENDING".to_string(),
            submitted_at: now,
            amount_cents: total_cents,
            invoice_number: (invoices.len() == 1)
                .then(|| invoices[0].invoice_number.clone())
                .flatten(),
            business_fingerprint: (invoices.len() == 1)
                .then(|| invoices[0].business_fingerprint.clone()),
            summary,
        });
        let _ = guard.append_event(&invoice_core::db::LedgerEvent {
            id: Uuid::new_v4(),
            entity_id: instance_code.clone(),
            event_type: "approval_submitted".to_string(),
            payload_json: json!({
                "provider": provider_id,
                "invoice_count": invoices.len(),
                "total_cents": total_cents,
            })
            .to_string(),
            created_at: now,
        });
    }

    crate::web::habit_agent::trigger_background_habit_distillation(
        state.clone(),
        crate::web::habit_agent::HabitDistillTrigger::Milestone,
    );

    Json(json!({
        "ok": true,
        "instanceCode": instance_code,
        "invoices": snapshot_batch_invoices(&state.ledger, &thread_id),
        "reimbursedLedger": snapshot_reimbursed_ledger(&state.ledger),
        "sessions": snapshot_sessions(&state.ledger),
    }))
    .into_response()
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApprovalReopenRequest {
    #[serde(default)]
    pub instance_code: Option<String>,
    #[serde(default)]
    pub invoice_ids: Vec<String>,
    #[serde(default)]
    pub cancel_remote: bool,
}

async fn try_cancel_remote_instance(state: &ServerState, instance_code: &str) -> (bool, String) {
    let Some(provider) = current_approval_provider(state) else {
        return (
            false,
            "未配置外部审批连接器，仅恢复本地票据状态".to_string(),
        );
    };
    match provider.cancel_approval_instance(instance_code).await {
        Ok(()) => (true, "已同步撤回远端审批单".to_string()),
        Err(err) => (
            false,
            format!("远端未能自动撤回（可能已驳回或手动撤回）：{err}"),
        ),
    }
}

/// 撤回（可选）并重新开放已提交票据为可报销状态，应对审批被打回或填错科目需重提场景
pub async fn post_reopen_feishu_approval(
    State(state): State<ServerState>,
    Json(req): Json<ApprovalReopenRequest>,
) -> Response {
    let thread_id = state.active.lock().await.session.thread_id.clone();
    let mut instance_code = req
        .instance_code
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string);
    if instance_code.is_none()
        && !req.invoice_ids.is_empty()
        && let Ok(guard) = state.ledger.lock()
        && let Ok(batch_invs) = guard.list_invoices_by_batch(&thread_id, None)
    {
        instance_code = batch_invs
            .into_iter()
            .find(|inv| req.invoice_ids.iter().any(|id| id == &inv.id.to_string()))
            .and_then(|inv| inv.approval_instance_id);
    }
    let (remote_canceled, remote_notice) = match (req.cancel_remote, instance_code.as_deref()) {
        (true, Some(code)) => try_cancel_remote_instance(&state, code).await,
        _ => (false, "已恢复为可报销状态".to_string()),
    };

    let now = Utc::now();
    let mut reopened = 0usize;
    if let Ok(guard) = state.ledger.lock() {
        if let Some(code) = instance_code.as_deref()
            && let Ok(hist_list) = guard.list_historical_approvals()
            && let Some(mut hist) = hist_list.into_iter().find(|h| h.instance_id == code)
        {
            hist.status = "CANCELED".to_string();
            let _ = guard.upsert_historical_approval(&hist);
        }
        if let Ok(batch_invs) = guard.list_invoices_by_batch(&thread_id, None) {
            for mut inv in batch_invs {
                let id_hit = req.invoice_ids.iter().any(|id| id == &inv.id.to_string());
                let inst_hit = instance_code
                    .as_deref()
                    .is_some_and(|c| inv.approval_instance_id.as_deref() == Some(c));
                if (id_hit || inst_hit) && inv.status == InvoiceStatus::Submitted {
                    inv.status = InvoiceStatus::Confirmed;
                    inv.approval_instance_id = None;
                    if guard.upsert_invoice(&inv, now).is_ok() {
                        reopened += 1;
                    }
                }
            }
        }
    }

    Json(json!({
        "ok": true,
        "reopenedCount": reopened,
        "remoteCanceled": remote_canceled,
        "remoteNotice": remote_notice,
        "invoices": snapshot_batch_invoices(&state.ledger, &thread_id),
        "reimbursedLedger": snapshot_reimbursed_ledger(&state.ledger),
        "sessions": snapshot_sessions(&state.ledger),
    }))
    .into_response()
}
