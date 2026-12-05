use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use chrono::Utc;
use invoice_core::db::Ledger;
use invoice_core::dedup::reconcile_invoices;
use invoice_core::model::{InvoiceStatus, MemoryEntry};
use serde_json::{Value, json};

use crate::error::AgentError;
use crate::tool::{AgentTool, ToolContext, ToolOutcome, ToolPermission, ToolSpec};

#[derive(Debug)]
pub struct LedgerQueryTool {
    ledger: Arc<Mutex<Ledger>>,
}

impl LedgerQueryTool {
    pub fn new(ledger: Arc<Mutex<Ledger>>) -> Self {
        Self { ledger }
    }
}

#[async_trait]
impl AgentTool for LedgerQueryTool {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: "ledger_query".to_string(),
            description: "查询本地 SQLite 账本中的发票列表与汇总统计".to_string(),
            parameters_schema: json!({
                "type": "object",
                "properties": { "status": { "type": "string" } }
            }),
            permission: ToolPermission::ReadOnly,
        }
    }

    async fn execute(
        &self,
        _tool_call_id: &str,
        args: Value,
        _ctx: &ToolContext,
    ) -> Result<ToolOutcome, AgentError> {
        let status_filter: Option<InvoiceStatus> = args
            .get("status")
            .and_then(|v| serde_json::from_value(v.clone()).ok());

        let invoices = {
            let guard = self.ledger.lock().map_err(|_| AgentError::ToolExecution {
                tool: "ledger_query".to_string(),
                message: "ledger lock poisoned".to_string(),
            })?;
            guard
                .list_invoices(status_filter)
                .map_err(|e| AgentError::ToolExecution {
                    tool: "ledger_query".to_string(),
                    message: e.to_string(),
                })?
        };

        let total_cents: i64 = invoices.iter().map(|i| i.amount_cents).sum();
        Ok(ToolOutcome::Completed(json!({
            "count": invoices.len(),
            "total_cents": total_cents,
            "invoices": invoices,
        })))
    }
}

#[derive(Debug)]
pub struct DedupCheckTool {
    ledger: Arc<Mutex<Ledger>>,
}

impl DedupCheckTool {
    pub fn new(ledger: Arc<Mutex<Ledger>>) -> Self {
        Self { ledger }
    }
}

#[async_trait]
impl AgentTool for DedupCheckTool {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: "dedup_check".to_string(),
            description: "结合历史审批记录执行发票号强主键与业务指纹双层防重对账".to_string(),
            parameters_schema: json!({ "type": "object" }),
            permission: ToolPermission::ReadOnly,
        }
    }

    async fn execute(
        &self,
        _tool_call_id: &str,
        _args: Value,
        _ctx: &ToolContext,
    ) -> Result<ToolOutcome, AgentError> {
        let (candidates, history) = {
            let guard = self.ledger.lock().map_err(|_| AgentError::ToolExecution {
                tool: "dedup_check".to_string(),
                message: "ledger lock poisoned".to_string(),
            })?;
            let invs = guard
                .list_invoices(None)
                .map_err(|e| AgentError::ToolExecution {
                    tool: "dedup_check".to_string(),
                    message: e.to_string(),
                })?;
            let hist =
                guard
                    .list_historical_approvals()
                    .map_err(|e| AgentError::ToolExecution {
                        tool: "dedup_check".to_string(),
                        message: e.to_string(),
                    })?;
            (invs, hist)
        };

        let matches = reconcile_invoices(&candidates, &history);
        Ok(ToolOutcome::Completed(json!({
            "match_count": matches.len(),
            "matches": matches,
        })))
    }
}

#[derive(Debug)]
pub struct MemorySaveTool {
    ledger: Arc<Mutex<Ledger>>,
}

impl MemorySaveTool {
    pub fn new(ledger: Arc<Mutex<Ledger>>) -> Self {
        Self { ledger }
    }
}

#[async_trait]
impl AgentTool for MemorySaveTool {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: "memory_save".to_string(),
            description: "保存用户的报销习惯、项目归属或常用事由到持久化 Memory".to_string(),
            parameters_schema: json!({
                "type": "object",
                "required": ["key", "content"],
                "properties": {
                    "key": { "type": "string" },
                    "content": { "type": "string" }
                }
            }),
            permission: ToolPermission::LocalWrite,
        }
    }

    async fn execute(
        &self,
        _tool_call_id: &str,
        args: Value,
        _ctx: &ToolContext,
    ) -> Result<ToolOutcome, AgentError> {
        let key =
            args.get("key")
                .and_then(Value::as_str)
                .ok_or_else(|| AgentError::ToolExecution {
                    tool: "memory_save".to_string(),
                    message: "missing key".to_string(),
                })?;
        let content = args.get("content").and_then(Value::as_str).ok_or_else(|| {
            AgentError::ToolExecution {
                tool: "memory_save".to_string(),
                message: "missing content".to_string(),
            }
        })?;

        let entry = MemoryEntry {
            key: key.to_string(),
            content: content.to_string(),
            updated_at: Utc::now(),
        };
        let guard = self.ledger.lock().map_err(|_| AgentError::ToolExecution {
            tool: "memory_save".to_string(),
            message: "ledger lock poisoned".to_string(),
        })?;
        guard
            .upsert_memory(&entry)
            .map_err(|e| AgentError::ToolExecution {
                tool: "memory_save".to_string(),
                message: e.to_string(),
            })?;

        Ok(ToolOutcome::Completed(json!({ "saved": entry.key })))
    }
}
