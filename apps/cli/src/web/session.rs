use std::path::Path;
use std::sync::{Arc, Mutex, RwLock};

use chrono::{Datelike, Utc};
use invoice_agent::agui::{AgUiCard, AgUiEvent, CardType, EventSink};
use invoice_agent::runtime::AgentSession;
use invoice_agent::tools::config_tools::is_placeholder_config;
use invoice_core::db::{Ledger, WorkbenchSessionRecord};
use invoice_core::model::{
    AppConfig, Invoice, InvoiceCategory, InvoiceRole, InvoiceStatus, MemoryEntry,
    SubstituteAmountMode,
};
use serde::Serialize;
use serde_json::{Value, json};
use tokio::sync::mpsc;

pub use crate::web::artifacts::{
    ArtifactFileDto, list_print_artifacts, resolve_artifact_path,
    update_invoices_reimbursement_status,
};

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
    pub expense_type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub project_name: Option<String>,
    pub status: InvoiceStatus,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub invoice_number: Option<String>,
    pub has_itinerary: bool,
    pub extra_attachment_count: usize,
    pub role: InvoiceRole,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ticket_face_yuan: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub actual_paid_yuan: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub substitute_amount_mode: Option<SubstituteAmountMode>,
    pub substitute_linked: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source_url: Option<String>,
    pub has_original_file: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub approval_instance_id: Option<String>,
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
                .map(|inv: &Invoice| {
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
                        ticket_face_yuan: sub
                            .and_then(|m| m.ticket_face_cents)
                            .map(format_cents_yuan),
                        actual_paid_yuan: sub
                            .and_then(|m| m.actual_paid_cents)
                            .map(format_cents_yuan),
                        substitute_amount_mode: sub.map(|m| m.amount_mode),
                        substitute_linked: sub.is_some_and(|m| !m.target_expense_ids.is_empty()),
                        source_url: inv.cloud_download_url(),
                        has_original_file: inv.has_original_file(),
                        approval_instance_id: inv.approval_instance_id.clone(),
                    }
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
