use std::path::{Component, Path, PathBuf};
use std::sync::{Arc, Mutex};

use chrono::Utc;
use invoice_core::db::{Ledger, LedgerEvent};
use invoice_core::model::{HistoricalApproval, InvoiceStatus};
use serde::Serialize;
use serde_json::json;
use uuid::Uuid;

use crate::web::session::{InvoiceRowDto, snapshot_invoices};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArtifactFileDto {
    pub name: String,
    pub kind: String,
    pub url: String,
}

fn collect_artifact_files_in(
    dir_rel: &str,
    out: &mut Vec<(std::time::SystemTime, ArtifactFileDto)>,
) {
    let Ok(entries) = std::fs::read_dir(dir_rel) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if path.is_dir() {
            let sub_rel = format!("{dir_rel}/{name}");
            let Ok(sub_entries) = std::fs::read_dir(&sub_rel) else {
                continue;
            };
            for sub in sub_entries.flatten() {
                push_artifact_file(&sub.path(), &sub_rel, out);
            }
        } else {
            push_artifact_file(&path, dir_rel, out);
        }
    }
}

fn push_artifact_file(
    path: &Path,
    dir_rel: &str,
    out: &mut Vec<(std::time::SystemTime, ArtifactFileDto)>,
) {
    if !path.is_file() {
        return;
    }
    let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
        return;
    };
    let kind = match path.extension().and_then(|e| e.to_str()) {
        Some(ext) if ext.eq_ignore_ascii_case("html") => "html",
        Some(ext) if ext.eq_ignore_ascii_case("xlsx") => "xlsx",
        Some(ext) if ext.eq_ignore_ascii_case("zip") => "zip",
        Some(ext) if ext.eq_ignore_ascii_case("pdf") => "pdf",
        _ => return,
    };
    let mtime = path
        .metadata()
        .and_then(|m| m.modified())
        .unwrap_or(std::time::UNIX_EPOCH);
    out.push((
        mtime,
        ArtifactFileDto {
            name: name.to_string(),
            kind: kind.to_string(),
            url: format!("/api/artifacts/{dir_rel}/{name}"),
        },
    ));
}

pub fn list_print_artifacts() -> Vec<ArtifactFileDto> {
    let mut found = Vec::new();
    for dir in ["data/print_packets", "output"] {
        collect_artifact_files_in(dir, &mut found);
    }
    found.sort_by(|a, b| b.0.cmp(&a.0));
    found.into_iter().map(|(_, dto)| dto).collect()
}

pub fn resolve_artifact_path(rel_path: &str) -> Option<(PathBuf, &'static str)> {
    let clean = Path::new(rel_path);
    if clean.is_absolute()
        || clean
            .components()
            .any(|c| matches!(c, Component::ParentDir | Component::RootDir))
    {
        return None;
    }
    if !(rel_path.starts_with("data/print_packets/")
        || rel_path.starts_with("output/")
        || rel_path.starts_with("data/uploads/")
        || rel_path.starts_with("data/attachments/")
        || rel_path.starts_with("data/preview_cache/"))
    {
        return None;
    }
    if !clean.is_file() {
        return None;
    }
    let mime = match clean.extension().and_then(|e| e.to_str()) {
        Some(ext) if ext.eq_ignore_ascii_case("html") => "text/html; charset=utf-8",
        Some(ext) if ext.eq_ignore_ascii_case("xlsx") => {
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        }
        Some(ext) if ext.eq_ignore_ascii_case("zip") => "application/zip",
        Some(ext) if ext.eq_ignore_ascii_case("pdf") => "application/pdf",
        Some(ext) if ext.eq_ignore_ascii_case("png") => "image/png",
        Some(ext) if ext.eq_ignore_ascii_case("jpg") || ext.eq_ignore_ascii_case("jpeg") => {
            "image/jpeg"
        }
        Some(ext) if ext.eq_ignore_ascii_case("webp") => "image/webp",
        _ => "application/octet-stream",
    };
    Some((clean.to_path_buf(), mime))
}

/// 手动将发票在「待提交（confirmed）」与「已报销（submitted）」间切换，并同步写入历史防重底库与审计事件
pub fn update_invoices_reimbursement_status(
    ledger: &Arc<Mutex<Ledger>>,
    ids: &[String],
    target_status: InvoiceStatus,
) -> Result<Vec<InvoiceRowDto>, String> {
    if !matches!(
        target_status,
        InvoiceStatus::Submitted | InvoiceStatus::Confirmed
    ) {
        return Err("only confirmed or submitted status is supported".to_string());
    }
    let now = Utc::now();
    {
        let guard = ledger
            .lock()
            .map_err(|_| "ledger lock poisoned".to_string())?;
        let all = guard.list_invoices(None).map_err(|e| e.to_string())?;
        for mut inv in all {
            if !ids.iter().any(|id| id == &inv.id.to_string()) {
                continue;
            }
            inv.status = target_status;
            guard.upsert_invoice(&inv, now).map_err(|e| e.to_string())?;

            let event_type = if target_status == InvoiceStatus::Submitted {
                "invoice_marked_reimbursed"
            } else {
                "invoice_reverted_to_confirmed"
            };
            let _ = guard.append_event(&LedgerEvent {
                id: Uuid::new_v4(),
                entity_id: inv.id.to_string(),
                event_type: event_type.to_string(),
                payload_json: json!({ "source": "manual_ui", "status": target_status }).to_string(),
                created_at: now,
            });

            let hist_status = if target_status == InvoiceStatus::Submitted {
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
    Ok(snapshot_invoices(ledger))
}
