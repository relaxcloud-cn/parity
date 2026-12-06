use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use chrono::Utc;
use invoice_core::db::Ledger;
use invoice_core::dedup::reconcile_invoices;
use invoice_core::model::{HistoricalApproval, InvoiceStatus, MemoryEntry};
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
        ctx: &ToolContext,
    ) -> Result<ToolOutcome, AgentError> {
        let status_filter: Option<InvoiceStatus> = args
            .get("status")
            .and_then(|v| serde_json::from_value(v.clone()).ok());

        let invoices = {
            let guard = self.ledger.lock().map_err(|_| AgentError::ToolExecution {
                tool: "ledger_query".to_string(),
                message: "ledger lock poisoned".to_string(),
            })?;
            let list_res = match ctx.batch_id() {
                Some(bid) => guard.list_invoices_by_batch(bid, status_filter),
                None => guard.list_invoices(status_filter),
            };
            list_res.map_err(|e| AgentError::ToolExecution {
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

fn load_dedup_inputs(
    guard: &Ledger,
    batch_id: Option<&str>,
) -> Result<(Vec<invoice_core::model::Invoice>, Vec<HistoricalApproval>), AgentError> {
    let invs = match batch_id {
        Some(bid) => guard.list_invoices_by_batch(bid, None),
        None => guard.list_invoices(None),
    }
    .map_err(|e| AgentError::ToolExecution {
        tool: "dedup_check".to_string(),
        message: e.to_string(),
    })?;
    let mut hist = guard
        .list_historical_approvals()
        .map_err(|e| AgentError::ToolExecution {
            tool: "dedup_check".to_string(),
            message: e.to_string(),
        })?;
    // 跨批次共享已报销台账防重：将其他批次已提交（Submitted）的票据纳入历史审批台账
    if let Ok(submitted) = guard.list_invoices(Some(InvoiceStatus::Submitted)) {
        for sub in submitted {
            if batch_id.is_some_and(|b| sub.batch_id.as_deref() == Some(b)) {
                continue;
            }
            let inst_id = sub
                .approval_instance_id
                .clone()
                .unwrap_or_else(|| format!("reimbursed:{}", sub.id));
            if !hist.iter().any(|h| h.instance_id == inst_id) {
                hist.push(HistoricalApproval {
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
    Ok((invs, hist))
}

#[async_trait]
impl AgentTool for DedupCheckTool {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: "dedup_check".to_string(),
            description: "对本批次已通过 ledger_upsert 登记入账的票据执行发票号强主键与业务指纹双层防重对账（请先调用 ledger_upsert 入账，再调用本工具；若本批次尚无已入账票据将返回 checked_count=0）"
                .to_string(),
            parameters_schema: json!({ "type": "object" }),
            permission: ToolPermission::ReadOnly,
        }
    }

    async fn execute(
        &self,
        _tool_call_id: &str,
        _args: Value,
        ctx: &ToolContext,
    ) -> Result<ToolOutcome, AgentError> {
        let (candidates, history) = {
            let guard = self.ledger.lock().map_err(|_| AgentError::ToolExecution {
                tool: "dedup_check".to_string(),
                message: "ledger lock poisoned".to_string(),
            })?;
            load_dedup_inputs(&guard, ctx.batch_id())?
        };

        if candidates.is_empty() {
            return Ok(ToolOutcome::Completed(json!({
                "checked_count": 0,
                "history_count": history.len(),
                "match_count": 0,
                "downgraded_count": 0,
                "matches": [],
                "warning": "本批次尚无任何已入账票据（checked_count=0），本次对账未检查任何发票！严禁向用户宣称“防重核验通过”，请先调用 ledger_upsert 登记候选票据后再执行防重对账。",
            })));
        }

        let matches = reconcile_invoices(&candidates, &history);
        let mut downgraded_count = 0usize;
        if !matches.is_empty()
            && let Ok(guard) = self.ledger.lock()
        {
            let now = Utc::now();
            for m in &matches {
                if let Some(orig) = candidates.iter().find(|c| c.id == m.invoice_id)
                    && matches!(
                        orig.status,
                        InvoiceStatus::Pending
                            | InvoiceStatus::NeedsInput
                            | InvoiceStatus::Confirmed
                    )
                    && !guard
                        .has_event(&orig.id.to_string(), "duplicate_override_confirmed")
                        .unwrap_or(false)
                {
                    let mut updated = orig.clone();
                    updated.status = InvoiceStatus::DuplicateSuspected;
                    if guard.upsert_invoice(&updated, now).is_ok() {
                        downgraded_count += 1;
                    }
                }
            }
        }
        Ok(ToolOutcome::Completed(json!({
            "checked_count": candidates.len(),
            "history_count": history.len(),
            "match_count": matches.len(),
            "downgraded_count": downgraded_count,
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
            description: "保存用户的报销习惯、项目归属或常用事由到持久化 Memory。\
                通用规则请复用固定标准 key 避免重复：home_city（常驻城市）、office_location（办公地）、\
                overtime_taxi_policy（加班与晚间返程打车）、dining_invoice_policy（餐饮招待）、fx_policy（外币汇率）；\
                特定出差地或客户项目请用 travel_<slug> 或 client_<slug>。"
                .to_string(),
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
