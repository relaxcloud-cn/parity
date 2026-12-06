use std::path::Path;

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use chrono::Utc;
use invoice_connector_feishu::approval::build_approval_preview_fields;
use invoice_core::fingerprint::format_yuan_cents;
use invoice_core::model::{ApprovalProvider, HistoricalApproval, Invoice, InvoiceStatus};
use serde::Deserialize;
use serde_json::{Value, json};
use uuid::Uuid;

use crate::feishu_cli::{build_feishu_connectors, env_or_dotenv};
use crate::web::batch::{snapshot_batch_invoices, snapshot_reimbursed_ledger, snapshot_sessions};
use crate::web::server::ServerState;

fn json_error(status: StatusCode, msg: impl Into<String>) -> Response {
    (status, Json(json!({ "error": msg.into() }))).into_response()
}

fn current_approval_provider(state: &ServerState) -> Option<std::sync::Arc<dyn ApprovalProvider>> {
    let dotenv = state.dotenv.read().ok()?.clone();
    let cfg = state.current_cfg();
    let (_, provider) = build_feishu_connectors(&dotenv, &state.feishu_token_path, &cfg);
    provider
}

/// 同步飞书历史报销审批到本地 `SQLite` 防重台账（可在绑定模板后自动调用，也可手动触发）
pub async fn sync_feishu_approvals_into_ledger(state: &ServerState) -> Result<usize, String> {
    let Some(provider) = current_approval_provider(state) else {
        return Err("尚未绑定飞书审批模板或未完成飞书扫码授权".to_string());
    };
    let fetched = provider
        .fetch_historical_approvals()
        .await
        .map_err(|e| format!("拉取飞书历史审批失败：{e}"))?;
    let now = Utc::now();
    let guard = state
        .ledger
        .lock()
        .map_err(|_| "ledger lock poisoned".to_string())?;
    for item in &fetched {
        let _ = guard.upsert_historical_approval(item);
    }
    let _ = guard.set_sync_cursor("approval_history:feishu_approval", &now.to_rfc3339(), now);
    Ok(fetched.len())
}

pub async fn post_sync_feishu_approvals(State(state): State<ServerState>) -> Response {
    match sync_feishu_approvals_into_ledger(&state).await {
        Ok(count) => Json(json!({
            "ok": true,
            "syncedCount": count,
            "reimbursedLedger": snapshot_reimbursed_ledger(&state.ledger),
        }))
        .into_response(),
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

    let schema = match current_approval_provider(&state) {
        Some(provider) => provider.fetch_approval_schema().await.ok().flatten(),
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

    Json(json!({
        "ok": true,
        "hasFeishuApproval": current_approval_provider(&state).is_some(),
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
            "尚未绑定飞书审批模板，请先在「偏好设置」中点选公司报销模板",
        );
    };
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
            return json_error(StatusCode::BAD_GATEWAY, format!("飞书提交审批失败：{err}"));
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
            provider: "feishu".to_string(),
            title: format!("飞书报销审批（共 {} 笔）", invoices.len()),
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
            event_type: "feishu_approval_submitted".to_string(),
            payload_json: json!({
                "invoice_count": invoices.len(),
                "total_cents": total_cents,
            })
            .to_string(),
            created_at: now,
        });
    }

    Json(json!({
        "ok": true,
        "instanceCode": instance_code,
        "invoices": snapshot_batch_invoices(&state.ledger, &thread_id),
        "reimbursedLedger": snapshot_reimbursed_ledger(&state.ledger),
        "sessions": snapshot_sessions(&state.ledger),
    }))
    .into_response()
}
