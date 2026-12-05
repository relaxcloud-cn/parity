use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use chrono::Utc;
use invoice_core::db::Ledger;
use invoice_core::model::{ApprovalProvider, InvoiceStatus};
use serde_json::{Value, json};
use uuid::Uuid;

use crate::agui::{AgUiCard, CardType};
use crate::error::AgentError;
use crate::tool::{AgentTool, ToolContext, ToolOutcome, ToolPermission, ToolSpec};

#[derive(Debug, Default)]
pub struct ShowCardTool;

#[async_trait]
impl AgentTool for ShowCardTool {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: "show_card".to_string(),
            description: "发射 AG-UI 可点击交互卡片并挂起等待用户决策".to_string(),
            parameters_schema: json!({
                "type": "object",
                "required": ["card_id", "card_type", "title", "payload"],
                "properties": {
                    "card_id": { "type": "string" },
                    "card_type": { "type": "string" },
                    "title": { "type": "string" },
                    "payload": { "type": "object" }
                }
            }),
            permission: ToolPermission::HitlCard,
        }
    }

    async fn execute(
        &self,
        tool_call_id: &str,
        args: Value,
        _ctx: &ToolContext,
    ) -> Result<ToolOutcome, AgentError> {
        let card_type: CardType = serde_json::from_value(
            args.get("card_type").cloned().unwrap_or(Value::Null),
        )
        .map_err(|e| AgentError::ToolExecution {
            tool: "show_card".to_string(),
            message: format!("invalid card_type: {e}"),
        })?;
        let card_id = args
            .get("card_id")
            .and_then(Value::as_str)
            .unwrap_or("card_auto")
            .to_string();
        let title = args
            .get("title")
            .and_then(Value::as_str)
            .unwrap_or("请确认")
            .to_string();
        let payload = args.get("payload").cloned().unwrap_or_else(|| json!({}));

        Ok(ToolOutcome::SuspendForCard(AgUiCard {
            card_id,
            tool_call_id: tool_call_id.to_string(),
            card_type,
            title,
            payload,
        }))
    }
}

pub struct ApprovalSubmitTool {
    ledger: Arc<Mutex<Ledger>>,
    provider: Arc<dyn ApprovalProvider>,
}

impl std::fmt::Debug for ApprovalSubmitTool {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ApprovalSubmitTool")
            .field("provider", &self.provider.name())
            .finish_non_exhaustive()
    }
}

impl ApprovalSubmitTool {
    pub fn new(ledger: Arc<Mutex<Ledger>>, provider: Arc<dyn ApprovalProvider>) -> Self {
        Self { ledger, provider }
    }
}

#[async_trait]
impl AgentTool for ApprovalSubmitTool {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: "approval_submit".to_string(),
            description: "向外部审批系统提交已确认发票（必须持一次性 approval_card_token）"
                .to_string(),
            parameters_schema: json!({
                "type": "object",
                "required": ["invoice_id", "approval_card_token"],
                "properties": {
                    "invoice_id": { "type": "string" },
                    "approval_card_token": { "type": "string" }
                }
            }),
            permission: ToolPermission::ExternalWrite,
        }
    }

    async fn execute(
        &self,
        _tool_call_id: &str,
        args: Value,
        _ctx: &ToolContext,
    ) -> Result<ToolOutcome, AgentError> {
        let id_str = args
            .get("invoice_id")
            .and_then(Value::as_str)
            .ok_or_else(|| AgentError::ToolExecution {
                tool: "approval_submit".to_string(),
                message: "missing invoice_id".to_string(),
            })?;
        let id = Uuid::parse_str(id_str).map_err(|e| AgentError::ToolExecution {
            tool: "approval_submit".to_string(),
            message: format!("invalid uuid: {e}"),
        })?;

        let mut invoice = {
            let guard = self.ledger.lock().map_err(|_| AgentError::ToolExecution {
                tool: "approval_submit".to_string(),
                message: "ledger lock poisoned".to_string(),
            })?;
            guard
                .get_invoice(id)
                .map_err(|e| AgentError::ToolExecution {
                    tool: "approval_submit".to_string(),
                    message: e.to_string(),
                })?
                .ok_or_else(|| AgentError::ToolExecution {
                    tool: "approval_submit".to_string(),
                    message: format!("invoice not found: {id}"),
                })?
        };

        let instance_code = self
            .provider
            .submit_invoice_approval(&invoice, false)
            .await
            .map_err(|e| AgentError::ToolExecution {
                tool: "approval_submit".to_string(),
                message: e.to_string(),
            })?;

        invoice.status = InvoiceStatus::Submitted;
        invoice.approval_instance_id = Some(instance_code.clone());
        if let Ok(guard) = self.ledger.lock() {
            let _ = guard.upsert_invoice(&invoice, Utc::now());
        }

        Ok(ToolOutcome::Completed(json!({
            "invoice_id": id.to_string(),
            "instance_code": instance_code,
        })))
    }
}
