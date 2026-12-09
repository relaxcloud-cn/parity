use axum::Json;
use axum::extract::{Path as AxumPath, State};
use axum::http::StatusCode;
use chrono::Utc;
use invoice_core::db::LedgerEvent;
use invoice_core::model::{
    HistoricalApproval, InvoiceCategory, InvoiceRole, InvoiceStatus, MemoryEntry, SubstituteMeta,
};
use serde::Deserialize;
use serde_json::{Value, json};
use uuid::Uuid;

use crate::web::batch::{snapshot_batch_invoices, snapshot_reimbursed_ledger, snapshot_sessions};
use crate::web::server::ServerState;
use crate::web::session::{snapshot_memories, update_invoices_reimbursement_status};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInvoiceRequest {
    pub id: String,
    #[serde(default)]
    pub category: Option<InvoiceCategory>,
    #[serde(default)]
    pub expense_type: Option<String>,
    #[serde(default)]
    pub status: Option<InvoiceStatus>,
    #[serde(default)]
    pub project_name: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub vendor: Option<String>,
    #[serde(default)]
    pub role: Option<InvoiceRole>,
}

fn apply_invoice_request_fields(inv: &mut invoice_core::model::Invoice, req: UpdateInvoiceRequest) {
    if let Some(role) = req.role {
        inv.role = role;
        if role == InvoiceRole::Substitute && inv.substitute_meta.is_none() {
            inv.substitute_meta = Some(SubstituteMeta {
                ticket_face_cents: Some(inv.amount_cents),
                ..SubstituteMeta::default()
            });
        }
    }
    if let Some(cat) = req.category {
        inv.category = cat;
    }
    if let Some(et) = req.expense_type {
        let trimmed = et.trim();
        inv.expense_type = if trimmed.is_empty() {
            None
        } else {
            Some(trimmed.to_string())
        };
    }
    if let Some(st) = req.status {
        inv.status = st;
    }
    if let Some(proj) = req.project_name {
        let trimmed = proj.trim();
        inv.project_name = if trimmed.is_empty() {
            None
        } else {
            Some(trimmed.to_string())
        };
    }
    if let Some(desc) = req.description {
        inv.description = desc.trim().to_string();
    }
    if let Some(vendor) = req.vendor {
        let trimmed = vendor.trim();
        if !trimmed.is_empty() {
            inv.seller_name = trimmed.to_string();
        }
    }
}

pub async fn post_invoice_update(
    State(state): State<ServerState>,
    Json(req): Json<UpdateInvoiceRequest>,
) -> Result<Json<Value>, StatusCode> {
    let uuid = Uuid::parse_str(&req.id).map_err(|_| StatusCode::BAD_REQUEST)?;
    let now = Utc::now();
    {
        let guard = state
            .ledger
            .lock()
            .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
        let mut inv = guard
            .get_invoice(uuid)
            .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
            .ok_or(StatusCode::NOT_FOUND)?;

        let prev_status = inv.status;
        apply_invoice_request_fields(&mut inv, req);

        guard
            .upsert_invoice(&inv, now)
            .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

        let _ = guard.append_event(&LedgerEvent {
            id: Uuid::new_v4(),
            entity_id: inv.id.to_string(),
            event_type: "invoice_manual_updated".to_string(),
            payload_json: json!({
                "source": "manual_ui",
                "category": inv.category,
                "status": inv.status,
                "project_name": inv.project_name,
            })
            .to_string(),
            created_at: now,
        });

        if prev_status == InvoiceStatus::DuplicateSuspected
            && inv.status == InvoiceStatus::Confirmed
        {
            let _ = guard.append_event(&LedgerEvent {
                id: Uuid::new_v4(),
                entity_id: inv.id.to_string(),
                event_type: "duplicate_override_confirmed".to_string(),
                payload_json: json!({ "source": "manual_ui" }).to_string(),
                created_at: now,
            });
        }

        if inv.status == InvoiceStatus::Submitted || prev_status == InvoiceStatus::Submitted {
            let hist_status = if inv.status == InvoiceStatus::Submitted {
                "APPROVED"
            } else {
                "CANCELED"
            };
            let _ = guard.upsert_historical_approval(&HistoricalApproval {
                instance_id: format!("manual:{}", inv.id),
                provider: "manual".to_string(),
                title: format!("手动标记已报销 · {}", inv.seller_name),
                status: hist_status.to_string(),
                submitted_at: now,
                amount_cents: inv.amount_cents,
                invoice_number: inv.invoice_number.clone(),
                business_fingerprint: Some(inv.business_fingerprint.clone()),
                summary: inv.description.clone(),
            });
        }
    }

    let thread_id = state.active.lock().await.session.thread_id.clone();
    Ok(Json(json!({
        "invoices": snapshot_batch_invoices(&state.ledger, &thread_id),
        "reimbursedLedger": snapshot_reimbursed_ledger(&state.ledger),
        "sessions": snapshot_sessions(&state.ledger),
    })))
}

#[derive(Debug, Deserialize)]
pub struct UpdateInvoiceStatusRequest {
    pub ids: Vec<String>,
    pub status: InvoiceStatus,
}

pub async fn post_invoice_status(
    State(state): State<ServerState>,
    Json(req): Json<UpdateInvoiceStatusRequest>,
) -> Result<Json<Value>, StatusCode> {
    let _ = update_invoices_reimbursement_status(&state.ledger, &req.ids, req.status)
        .map_err(|_| StatusCode::BAD_REQUEST)?;
    if req.status == InvoiceStatus::Submitted {
        crate::web::habit_agent::trigger_background_habit_distillation(
            state.clone(),
            crate::web::habit_agent::HabitDistillTrigger::Milestone,
        );
    }
    let thread_id = state.active.lock().await.session.thread_id.clone();
    Ok(Json(json!({
        "invoices": snapshot_batch_invoices(&state.ledger, &thread_id),
        "reimbursedLedger": snapshot_reimbursed_ledger(&state.ledger),
        "sessions": snapshot_sessions(&state.ledger),
    })))
}

#[derive(Debug, Deserialize)]
pub struct UpsertMemoryRequest {
    pub key: String,
    pub content: String,
}

pub async fn post_memory_upsert(
    State(state): State<ServerState>,
    Json(req): Json<UpsertMemoryRequest>,
) -> Result<Json<Value>, StatusCode> {
    let key = req.key.trim();
    let content = req.content.trim();
    if key.is_empty() || content.is_empty() {
        return Err(StatusCode::BAD_REQUEST);
    }
    let guard = state
        .ledger
        .lock()
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    guard
        .upsert_memory(&MemoryEntry {
            key: key.to_string(),
            content: content.to_string(),
            updated_at: Utc::now(),
        })
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    let _ = guard.set_habit_suggestion_status(key, "accepted");
    drop(guard);
    Ok(Json(json!({
        "memories": snapshot_memories(&state.ledger),
    })))
}

pub async fn delete_memory_entry(
    State(state): State<ServerState>,
    AxumPath(key): AxumPath<String>,
) -> Result<Json<Value>, StatusCode> {
    let guard = state
        .ledger
        .lock()
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    let _ = guard
        .delete_memory(key.trim())
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    drop(guard);
    Ok(Json(json!({
        "memories": snapshot_memories(&state.ledger),
    })))
}
