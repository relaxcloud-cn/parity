use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use chrono::Utc;
use invoice_core::db::{HabitSuggestionRecord, Ledger};
use invoice_core::dedup::reconcile_invoices;
use invoice_core::model::{HistoricalApproval, InvoiceStatus};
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

fn default_memory_label(key: &str) -> String {
    match key {
        "home_city" => "常驻城市".to_string(),
        "office_location" => "办公地点".to_string(),
        "overtime_taxi_policy" => "加班打车规则".to_string(),
        "dining_invoice_policy" => "餐饮招待规则".to_string(),
        "fx_policy" => "外币折算规则".to_string(),
        other if other.starts_with("client_") => format!("客户映射 · {}", &other[7..]),
        other if other.starts_with("travel_") => format!("出差项目 · {}", &other[7..]),
        other => other.to_string(),
    }
}

#[async_trait]
impl AgentTool for MemorySaveTool {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: "memory_save".to_string(),
            description: "将值得长期复用的报销规律提交为「待审批的报销记忆建议」（不会直接写入正式记忆，需用户在「报销记忆」页审批采纳后才生效）。\
                严格区分单次事实与长期规则：单次偶发事由（如某笔团建打车、某次临时垫付）只更新该票据摘要，严禁调用本工具；\
                仅当用户表达明确可复用的长期偏好（常驻城市 home_city、办公地 office_location、加班打车规则 overtime_taxi_policy、\
                餐饮招待 dining_invoice_policy、外币规则 fx_policy、固定客户/项目 client_<slug>/travel_<slug>）时再调用。"
                .to_string(),
            parameters_schema: json!({
                "type": "object",
                "required": ["key", "content"],
                "properties": {
                    "key": { "type": "string" },
                    "label": { "type": "string", "description": "展示给用户审批的简短中文标题（可选）" },
                    "content": { "type": "string", "description": "拟写入正式报销记忆的规则内容" },
                    "evidence": { "type": "string", "description": "提议依据简述（可选）" }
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
        let key = args
            .get("key")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| AgentError::ToolExecution {
                tool: "memory_save".to_string(),
                message: "missing key".to_string(),
            })?;
        let content = args
            .get("content")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| AgentError::ToolExecution {
                tool: "memory_save".to_string(),
                message: "missing content".to_string(),
            })?;
        let label = args
            .get("label")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map_or_else(|| default_memory_label(key), ToString::to_string);
        let evidence = args
            .get("evidence")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("来自工作台核验对话提炼")
            .to_string();

        let suggestion = HabitSuggestionRecord {
            key: key.to_string(),
            label,
            suggested_content: content.to_string(),
            evidence,
            source_count: 1,
            status: "pending".to_string(),
            updated_at: Utc::now(),
        };
        let guard = self.ledger.lock().map_err(|_| AgentError::ToolExecution {
            tool: "memory_save".to_string(),
            message: "ledger lock poisoned".to_string(),
        })?;
        guard
            .upsert_pending_habit_suggestion(&suggestion)
            .map_err(|e| AgentError::ToolExecution {
                tool: "memory_save".to_string(),
                message: e.to_string(),
            })?;

        Ok(ToolOutcome::Completed(json!({
            "queued_for_approval": true,
            "key": suggestion.key,
            "notice": "已提交至「报销记忆」待审批队列（尚未生效），请告知用户前往「报销记忆」页采纳后才会生效，严禁宣称已自动记住。"
        })))
    }
}
