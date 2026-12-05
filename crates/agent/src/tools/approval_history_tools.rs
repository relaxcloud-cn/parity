use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use chrono::Utc;
use invoice_core::db::Ledger;
use invoice_core::model::ApprovalProvider;
use serde_json::{Value, json};

use crate::error::AgentError;
use crate::tool::{AgentTool, ToolContext, ToolOutcome, ToolPermission, ToolSpec};

/// 本地历史审批知识库只读查询（无外部网络依赖，即使未接入飞书也可作为 Agent 基建使用）
#[derive(Debug)]
pub struct ApprovalHistoryQueryTool {
    ledger: Arc<Mutex<Ledger>>,
}

impl ApprovalHistoryQueryTool {
    pub fn new(ledger: Arc<Mutex<Ledger>>) -> Self {
        Self { ledger }
    }
}

#[async_trait]
impl AgentTool for ApprovalHistoryQueryTool {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: "approval_history_query".to_string(),
            description:
                "检索本地 SQLite 历史报销审批底库（可用于参考历史分类/项目命名、核对重复报销依据）"
                    .to_string(),
            parameters_schema: json!({
                "type": "object",
                "properties": {
                    "status": { "type": "string", "description": "可选状态过滤，如 APPROVED / PENDING" },
                    "query": { "type": "string", "description": "可选关键词过滤（匹配标题、摘要、发票号）" },
                    "limit": { "type": "integer", "minimum": 1, "maximum": 100, "default": 30 }
                }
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
        let status_filter = args.get("status").and_then(Value::as_str);
        let query = args
            .get("query")
            .and_then(Value::as_str)
            .map(str::to_ascii_lowercase);
        let limit = args
            .get("limit")
            .and_then(Value::as_u64)
            .and_then(|v| usize::try_from(v).ok())
            .unwrap_or(30)
            .clamp(1, 100);

        let all = {
            let guard = self.ledger.lock().map_err(|_| AgentError::ToolExecution {
                tool: "approval_history_query".to_string(),
                message: "ledger lock poisoned".to_string(),
            })?;
            guard
                .list_historical_approvals()
                .map_err(|e| AgentError::ToolExecution {
                    tool: "approval_history_query".to_string(),
                    message: e.to_string(),
                })?
        };

        let matched: Vec<_> = all
            .into_iter()
            .filter(|h| {
                status_filter.is_none_or(|st| h.status.eq_ignore_ascii_case(st))
                    && query.as_ref().is_none_or(|q| {
                        h.title.to_ascii_lowercase().contains(q)
                            || h.summary.to_ascii_lowercase().contains(q)
                            || h.invoice_number
                                .as_deref()
                                .is_some_and(|n| n.to_ascii_lowercase().contains(q))
                    })
            })
            .take(limit)
            .collect();

        Ok(ToolOutcome::Completed(json!({
            "count": matched.len(),
            "approvals": matched,
        })))
    }
}

/// 可选冷启动 / 增量同步工具：从外部审批系统（如飞书审批）只读拉取历史报销单并落入本地 `SQLite` 底库
pub struct ApprovalHistorySyncTool {
    ledger: Arc<Mutex<Ledger>>,
    provider: Arc<dyn ApprovalProvider>,
}

impl std::fmt::Debug for ApprovalHistorySyncTool {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ApprovalHistorySyncTool")
            .field("provider", &self.provider.name())
            .finish_non_exhaustive()
    }
}

impl ApprovalHistorySyncTool {
    pub fn new(ledger: Arc<Mutex<Ledger>>, provider: Arc<dyn ApprovalProvider>) -> Self {
        Self { ledger, provider }
    }
}

#[async_trait]
impl AgentTool for ApprovalHistorySyncTool {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: "approval_history_sync".to_string(),
            description:
                "可选冷启动与增量同步：只读拉取历史报销审批并写入本地 SQLite 底库，供防重对账与提炼报销习惯记忆"
                    .to_string(),
            parameters_schema: json!({ "type": "object" }),
            permission: ToolPermission::ExternalRead,
        }
    }

    async fn execute(
        &self,
        _tool_call_id: &str,
        _args: Value,
        _ctx: &ToolContext,
    ) -> Result<ToolOutcome, AgentError> {
        let fetched = self
            .provider
            .fetch_historical_approvals()
            .await
            .map_err(|e| AgentError::ToolExecution {
                tool: "approval_history_sync".to_string(),
                message: e.to_string(),
            })?;

        let now = Utc::now();
        let mut approved_count = 0usize;
        let mut pending_count = 0usize;
        let mut sample_titles = Vec::new();

        {
            let guard = self.ledger.lock().map_err(|_| AgentError::ToolExecution {
                tool: "approval_history_sync".to_string(),
                message: "ledger lock poisoned".to_string(),
            })?;
            for item in &fetched {
                guard
                    .upsert_historical_approval(item)
                    .map_err(|e| AgentError::ToolExecution {
                        tool: "approval_history_sync".to_string(),
                        message: e.to_string(),
                    })?;
                if item.status.eq_ignore_ascii_case("APPROVED") {
                    approved_count += 1;
                } else if item.status.eq_ignore_ascii_case("PENDING") {
                    pending_count += 1;
                }
                if sample_titles.len() < 10 && !item.title.is_empty() {
                    sample_titles.push(item.title.clone());
                }
            }
            let cursor_key = format!("approval_history:{}", self.provider.name());
            guard
                .set_sync_cursor(&cursor_key, &now.to_rfc3339(), now)
                .map_err(|e| AgentError::ToolExecution {
                    tool: "approval_history_sync".to_string(),
                    message: e.to_string(),
                })?;
        }

        Ok(ToolOutcome::Completed(json!({
            "provider": self.provider.name(),
            "synced_count": fetched.len(),
            "approved_count": approved_count,
            "pending_count": pending_count,
            "synced_at": now.to_rfc3339(),
            "sample_titles": sample_titles,
            "hint": "历史审批已落入本地底库。可调用 approval_history_query 提炼常用项目/分类偏好写入 memory_save，并供 dedup_check 离线防重。"
        })))
    }
}
