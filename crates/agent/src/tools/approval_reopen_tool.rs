use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use chrono::Utc;
use invoice_core::db::Ledger;
use invoice_core::model::{ApprovalProvider, InvoiceStatus};
use serde::Deserialize;
use serde_json::{Value, json};

use crate::error::AgentError;
use crate::tool::{AgentTool, ToolContext, ToolOutcome, ToolPermission, ToolSpec};

/// 撤回远端审批单并将本地已提交票据恢复为可报销状态，应对审批被打回或填错科目需重提场景
pub struct ApprovalReopenTool {
    ledger: Arc<Mutex<Ledger>>,
    provider: Option<Arc<dyn ApprovalProvider>>,
}

impl std::fmt::Debug for ApprovalReopenTool {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ApprovalReopenTool")
            .field("provider", &self.provider.as_ref().map(|p| p.name()))
            .finish_non_exhaustive()
    }
}

impl ApprovalReopenTool {
    pub fn new(ledger: Arc<Mutex<Ledger>>, provider: Option<Arc<dyn ApprovalProvider>>) -> Self {
        Self { ledger, provider }
    }
}

#[derive(Debug, Default, Deserialize)]
struct ReopenArgs {
    #[serde(default)]
    instance_code: Option<String>,
    #[serde(default)]
    invoice_ids: Vec<String>,
    #[serde(default = "default_true")]
    cancel_remote: bool,
}

fn default_true() -> bool {
    true
}

fn resolve_instance_code(
    ledger: &Arc<Mutex<Ledger>>,
    batch_id: Option<&str>,
    explicit: Option<&str>,
    invoice_ids: &[String],
) -> Option<String> {
    let cleaned = explicit
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string);
    if cleaned.is_some() || invoice_ids.is_empty() {
        return cleaned;
    }
    let guard = ledger.lock().ok()?;
    let list = match batch_id {
        Some(bid) => guard.list_invoices_by_batch(bid, None).ok()?,
        None => guard.list_invoices(None).ok()?,
    };
    list.into_iter()
        .find(|inv| invoice_ids.iter().any(|id| id == &inv.id.to_string()))
        .and_then(|inv| inv.approval_instance_id)
}

fn reopen_local_records(
    ledger: &Arc<Mutex<Ledger>>,
    batch_id: Option<&str>,
    instance_code: Option<&str>,
    invoice_ids: &[String],
) -> Result<usize, AgentError> {
    let guard = ledger.lock().map_err(|_| AgentError::ToolExecution {
        tool: "approval_reopen".to_string(),
        message: "ledger lock poisoned".to_string(),
    })?;
    if let Some(code) = instance_code
        && let Ok(hist_list) = guard.list_historical_approvals()
        && let Some(mut hist) = hist_list.into_iter().find(|h| h.instance_id == code)
    {
        hist.status = "CANCELED".to_string();
        let _ = guard.upsert_historical_approval(&hist);
    }
    let now = Utc::now();
    let list = match batch_id {
        Some(bid) => guard.list_invoices_by_batch(bid, None),
        None => guard.list_invoices(None),
    }
    .map_err(|e| AgentError::ToolExecution {
        tool: "approval_reopen".to_string(),
        message: e.to_string(),
    })?;
    let mut reopened = 0usize;
    for mut inv in list {
        let id_hit = invoice_ids.iter().any(|id| id == &inv.id.to_string());
        let inst_hit =
            instance_code.is_some_and(|c| inv.approval_instance_id.as_deref() == Some(c));
        if (id_hit || inst_hit) && inv.status == InvoiceStatus::Submitted {
            inv.status = InvoiceStatus::Confirmed;
            inv.approval_instance_id = None;
            if guard.upsert_invoice(&inv, now).is_ok() {
                reopened += 1;
            }
        }
    }
    Ok(reopened)
}

#[async_trait]
impl AgentTool for ApprovalReopenTool {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: "approval_reopen".to_string(),
            description: "撤回已提交的飞书审批单并将对应票据从已提交恢复为可报销状态，用于审批被打回或填错科目需要修改重提的场景。".to_string(),
            parameters_schema: json!({
                "type": "object",
                "properties": {
                    "instance_code": {
                        "type": "string",
                        "description": "飞书审批单号（可选，若省略则会根据 invoice_ids 自动反查）"
                    },
                    "invoice_ids": {
                        "type": "array",
                        "items": { "type": "string" },
                        "description": "需要撤回并恢复为可报销的票据 ID 列表"
                    },
                    "cancel_remote": {
                        "type": "boolean",
                        "description": "是否同步调用飞书接口撤回远端审批单（默认 true；若审批已在飞书端被打回会自动容错并继续恢复本地状态）"
                    }
                }
            }),
            permission: ToolPermission::LocalWrite,
        }
    }

    async fn execute(
        &self,
        _tool_call_id: &str,
        args: Value,
        ctx: &ToolContext,
    ) -> Result<ToolOutcome, AgentError> {
        let input: ReopenArgs =
            serde_json::from_value(args).map_err(|e| AgentError::ToolExecution {
                tool: "approval_reopen".to_string(),
                message: format!("invalid approval_reopen args: {e}"),
            })?;
        let instance_code = resolve_instance_code(
            &self.ledger,
            ctx.batch_id(),
            input.instance_code.as_deref(),
            &input.invoice_ids,
        );
        let (remote_canceled, remote_notice) = match (
            input.cancel_remote,
            instance_code.as_deref(),
            self.provider.as_ref(),
        ) {
            (true, Some(code), Some(provider)) => {
                match provider.cancel_approval_instance(code).await {
                    Ok(()) => (true, "已同步撤回飞书审批单".to_string()),
                    Err(err) => (
                        false,
                        format!("飞书端未能自动撤回（可能已驳回或手动撤回）：{err}"),
                    ),
                }
            }
            _ => (false, "已恢复本地票据为可报销状态".to_string()),
        };

        let reopened_count = reopen_local_records(
            &self.ledger,
            ctx.batch_id(),
            instance_code.as_deref(),
            &input.invoice_ids,
        )?;
        Ok(ToolOutcome::Completed(json!({
            "instance_code": instance_code,
            "reopened_count": reopened_count,
            "remote_canceled": remote_canceled,
            "remote_notice": remote_notice,
        })))
    }
}
