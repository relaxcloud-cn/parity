use std::path::{Component, Path, PathBuf};
use std::sync::{Arc, Mutex, RwLock};

use chrono::{Datelike, Utc};
use invoice_agent::agui::{AgUiCard, AgUiEvent, CardType, EventSink};
use invoice_agent::runtime::AgentSession;
use invoice_agent::tools::config_tools::is_placeholder_config;
use invoice_core::db::{Ledger, LedgerEvent, WorkbenchSessionRecord};
use invoice_core::model::{
    AppConfig, HistoricalApproval, Invoice, InvoiceCategory, InvoiceStatus, MemoryEntry,
};
use serde::Serialize;
use serde_json::{Value, json};
use tokio::sync::mpsc;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArtifactFileDto {
    pub name: String,
    pub kind: String,
    pub url: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InvoiceRowDto {
    pub id: String,
    pub service_date: String,
    pub vendor: String,
    pub description: String,
    pub amount_yuan: String,
    pub category: InvoiceCategory,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub project_name: Option<String>,
    pub status: InvoiceStatus,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub invoice_number: Option<String>,
    pub has_itinerary: bool,
}

pub fn format_cents_yuan(cents: i64) -> String {
    let sign = if cents < 0 { "-" } else { "" };
    let abs = cents.unsigned_abs();
    format!("{sign}{}.{:02}", abs / 100, abs % 100)
}

pub fn snapshot_invoices(ledger: &Arc<Mutex<Ledger>>) -> Vec<InvoiceRowDto> {
    ledger
        .lock()
        .ok()
        .and_then(|g| g.list_invoices(None).ok())
        .map(|list| {
            list.iter()
                .map(|inv: &Invoice| InvoiceRowDto {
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
                })
                .collect()
        })
        .unwrap_or_default()
}

pub fn snapshot_memories(ledger: &Arc<Mutex<Ledger>>) -> Vec<MemoryEntry> {
    ledger
        .lock()
        .ok()
        .and_then(|g| g.list_memories().ok())
        .unwrap_or_default()
}

/// 同时推送给 SSE 通道并录制前端时间线（用于持久化到 SQLite，刷新零丢失）
pub struct RecordingSink {
    tx: mpsc::UnboundedSender<AgUiEvent>,
    timeline: Mutex<Vec<Value>>,
}

impl RecordingSink {
    pub fn new(tx: mpsc::UnboundedSender<AgUiEvent>, initial: Vec<Value>) -> Self {
        Self {
            tx,
            timeline: Mutex::new(initial),
        }
    }

    pub fn into_timeline(self) -> Vec<Value> {
        self.timeline.into_inner().unwrap_or_default()
    }

    fn record(&self, event: &AgUiEvent) {
        let Ok(mut list) = self.timeline.lock() else {
            return;
        };
        match event {
            AgUiEvent::TextMessageStart { message_id, .. } => {
                if !list
                    .iter()
                    .any(|v| v["kind"] == "assistant" && v["id"] == *message_id)
                {
                    list.push(json!({
                        "kind": "assistant",
                        "id": message_id,
                        "text": "",
                        "streaming": false
                    }));
                }
            }
            AgUiEvent::TextMessageContent { message_id, delta } => {
                if let Some(item) = list
                    .iter_mut()
                    .find(|v| v["kind"] == "assistant" && v["id"] == *message_id)
                {
                    let prev = item["text"].as_str().unwrap_or_default();
                    item["text"] = Value::String(format!("{prev}{delta}"));
                } else {
                    list.push(json!({
                        "kind": "assistant",
                        "id": message_id,
                        "text": delta,
                        "streaming": false
                    }));
                }
            }
            AgUiEvent::ToolCallStart {
                tool_call_id,
                tool_name,
            } => {
                list.push(json!({
                    "kind": "tool",
                    "id": tool_call_id,
                    "toolName": tool_name,
                    "done": false
                }));
            }
            AgUiEvent::ToolCallEnd { tool_call_id } => {
                if let Some(item) = list
                    .iter_mut()
                    .find(|v| v["kind"] == "tool" && v["id"] == *tool_call_id)
                {
                    item["done"] = Value::Bool(true);
                }
            }
            AgUiEvent::InteractiveCard { card } => {
                list.push(json!({
                    "kind": "card",
                    "id": card.card_id,
                    "card": card,
                    "state": "pending"
                }));
            }
            AgUiEvent::RunError { message, .. } => {
                list.push(json!({
                    "kind": "assistant",
                    "id": format!("err_{}", Utc::now().timestamp_millis()),
                    "text": format!("处理未完成：{message}"),
                    "streaming": false
                }));
            }
            _ => {}
        }
    }
}

impl EventSink for RecordingSink {
    fn emit(&self, event: AgUiEvent) {
        self.record(&event);
        let _ = self.tx.send(event);
    }
}

pub fn default_batch_title() -> String {
    let now = Utc::now();
    format!("{}年{:02}月报销核验", now.year(), now.month())
}

pub fn build_profile_setup_card(cfg: &AppConfig, memories: &[MemoryEntry]) -> AgUiCard {
    let home_city = memories
        .iter()
        .find(|m| m.key == "home_city")
        .map_or("", |m| m.content.as_str());
    let project_map = memories
        .iter()
        .find(|m| m.key == "project_city_map")
        .map_or("", |m| m.content.as_str());
    let is_placeholder = is_placeholder_config(cfg);

    AgUiCard {
        card_id: format!("card_profile_{}", Utc::now().timestamp_millis()),
        tool_call_id: "onboarding_profile".to_string(),
        card_type: CardType::ProfileSetup,
        title: if is_placeholder {
            "初始化个人与开票抬头"
        } else {
            "调整报销档案与归类偏好"
        }
        .to_string(),
        payload: json!({
            "name": if cfg.profile.name == "张三" { "" } else { cfg.profile.name.as_str() },
            "department": if cfg.profile.name == "张三" { "" } else { cfg.profile.department.as_str() },
            "title": if cfg.profile.name == "张三" { "" } else { cfg.profile.title.as_str() },
            "buyerName": if cfg.company.buyer_name == "示例科技有限公司" { "" } else { cfg.company.buyer_name.as_str() },
            "buyerTaxId": if cfg.company.buyer_tax_id.contains("XXXX") { "" } else { cfg.company.buyer_tax_id.as_str() },
            "homeCity": home_city,
            "projectMappings": project_map,
        }),
    }
}

pub fn seed_onboarding_timeline(cfg: &AppConfig, memories: &[MemoryEntry]) -> Vec<Value> {
    if !is_placeholder_config(cfg) {
        return Vec::new();
    }
    let card = build_profile_setup_card(cfg, memories);
    vec![
        json!({
            "kind": "assistant",
            "id": "msg_welcome_onboarding",
            "text": "欢迎使用智能票据工作台！首次使用只需 3 步：\n1. **建档（下方卡片）**：填写姓名/部门/职务（用于打印贴票单签名）；国内增值税发票可填公司抬头与税号，**国外报销仅需收据可留空**。\n2. **收票（二选一）**：直接导入本地发票/海外收据 PDF/OFD，或按需在「设置」中扫码连接飞书邮箱。\n3. **可选冷启动**：如连接了飞书，可同步历史报销审批作为本地防重与习惯记忆底库（不连飞书也可完全离线使用）。",
            "streaming": false
        }),
        json!({
            "kind": "card",
            "id": card.card_id,
            "card": card,
            "state": "pending"
        }),
    ]
}

pub fn save_profile_from_payload(
    payload: &Value,
    config: &Arc<RwLock<AppConfig>>,
    config_path: &Path,
    ledger: &Arc<Mutex<Ledger>>,
) -> Result<AppConfig, String> {
    let updated = {
        let mut guard = config
            .write()
            .map_err(|_| "config lock poisoned".to_string())?;
        let apply = |key: &str, target: &mut String| {
            if let Some(val) = payload.get(key).and_then(Value::as_str)
                && !val.trim().is_empty()
            {
                *target = val.trim().to_string();
            }
        };
        apply("name", &mut guard.profile.name);
        apply("department", &mut guard.profile.department);
        apply("title", &mut guard.profile.title);
        apply("buyerName", &mut guard.company.buyer_name);
        apply("buyerTaxId", &mut guard.company.buyer_tax_id);
        guard.clone()
    };

    if let Some(parent) = config_path.parent()
        && !parent.as_os_str().is_empty()
    {
        let _ = std::fs::create_dir_all(parent);
    }
    let yaml = serde_yaml::to_string(&updated).map_err(|e| e.to_string())?;
    std::fs::write(config_path, yaml).map_err(|e| e.to_string())?;

    if let Ok(guard) = ledger.lock() {
        for (field, mem_key) in [
            ("homeCity", "home_city"),
            ("projectMappings", "project_city_map"),
        ] {
            if let Some(val) = payload.get(field).and_then(Value::as_str)
                && !val.trim().is_empty()
            {
                let _ = guard.upsert_memory(&MemoryEntry {
                    key: mem_key.to_string(),
                    content: val.trim().to_string(),
                    updated_at: Utc::now(),
                });
            }
        }
    }
    Ok(updated)
}

pub fn persist_session(
    ledger: &Arc<Mutex<Ledger>>,
    title: &str,
    created_at: chrono::DateTime<Utc>,
    session: &AgentSession,
    timeline: &[Value],
) {
    let Ok(agent_session_json) = serde_json::to_string(session) else {
        return;
    };
    let Ok(timeline_json) = serde_json::to_string(timeline) else {
        return;
    };
    let rec = WorkbenchSessionRecord {
        thread_id: session.thread_id.clone(),
        title: title.to_string(),
        status: "active".to_string(),
        agent_session_json,
        timeline_json,
        created_at,
        updated_at: Utc::now(),
    };
    if let Ok(guard) = ledger.lock() {
        let _ = guard.upsert_workbench_session(&rec);
    }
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

            // 同步更新本地历史审批底库：标记已报销后，后续重复导入同票将被 dedup_check 自动拦截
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
