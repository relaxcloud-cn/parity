use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use chrono::Utc;
use invoice_core::db::Ledger;
use invoice_core::model::ApprovalProvider;
use serde_json::{Value, json};

use crate::error::AgentError;
use crate::tool::{AgentTool, ToolContext, ToolOutcome, ToolPermission, ToolSpec};
use crate::tools::mail_tools::{build_feishu_auth_card, is_feishu_auth_error};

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
    provider: Option<Arc<dyn ApprovalProvider>>,
}

impl std::fmt::Debug for ApprovalHistorySyncTool {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ApprovalHistorySyncTool")
            .field("provider", &self.provider.as_ref().map(|p| p.name()))
            .finish_non_exhaustive()
    }
}

impl ApprovalHistorySyncTool {
    pub fn new(ledger: Arc<Mutex<Ledger>>, provider: Arc<dyn ApprovalProvider>) -> Self {
        Self {
            ledger,
            provider: Some(provider),
        }
    }

    pub fn new_optional(
        ledger: Arc<Mutex<Ledger>>,
        provider: Option<Arc<dyn ApprovalProvider>>,
    ) -> Self {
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
        tool_call_id: &str,
        _args: Value,
        _ctx: &ToolContext,
    ) -> Result<ToolOutcome, AgentError> {
        let Some(provider) = &self.provider else {
            return Ok(ToolOutcome::SuspendForCard(build_feishu_auth_card(
                tool_call_id,
                "approval_history_sync",
                "同步历史报销审批",
                "尚未连接飞书审批服务，请扫码授权并确认审批配置后自动继续同步。",
                true,
            )));
        };

        let fetched = match provider.fetch_historical_approvals().await {
            Ok(items) => items,
            Err(err) => {
                let msg = err.to_string();
                if is_feishu_auth_error(&msg) {
                    return Ok(ToolOutcome::SuspendForCard(build_feishu_auth_card(
                        tool_call_id,
                        "approval_history_sync",
                        "同步历史报销审批",
                        &msg,
                        false,
                    )));
                }
                return Err(AgentError::ToolExecution {
                    tool: "approval_history_sync".to_string(),
                    message: msg,
                });
            }
        };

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
            let cursor_key = format!("approval_history:{}", provider.name());
            guard
                .set_sync_cursor(&cursor_key, &now.to_rfc3339(), now)
                .map_err(|e| AgentError::ToolExecution {
                    tool: "approval_history_sync".to_string(),
                    message: e.to_string(),
                })?;
        }

        Ok(ToolOutcome::Completed(json!({
            "provider": provider.name(),
            "synced_count": fetched.len(),
            "approved_count": approved_count,
            "pending_count": pending_count,
            "synced_at": now.to_rfc3339(),
            "sample_titles": sample_titles,
            "hint": "历史审批已落入本地底库。可调用 approval_history_query 提炼常用项目/分类偏好写入 memory_save，并供 dedup_check 离线防重。"
        })))
    }
}

/// 读取企业飞书审批模板的自定义控件结构（用于提交前按公司真实表单字段精确组装审批单）
pub struct ApprovalTemplateInspectTool {
    provider: Option<Arc<dyn ApprovalProvider>>,
}

impl std::fmt::Debug for ApprovalTemplateInspectTool {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ApprovalTemplateInspectTool")
            .field("provider", &self.provider.as_ref().map(|p| p.name()))
            .finish()
    }
}

impl ApprovalTemplateInspectTool {
    pub fn new_optional(provider: Option<Arc<dyn ApprovalProvider>>) -> Self {
        Self { provider }
    }
}

#[async_trait]
impl AgentTool for ApprovalTemplateInspectTool {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: "approval_template_inspect".to_string(),
            description: "读取公司飞书报销审批模板的表单控件结构（widget id、类型、必填项），用于组装真实审批单并弹出确认卡".to_string(),
            parameters_schema: json!({ "type": "object" }),
            permission: ToolPermission::ExternalRead,
        }
    }

    async fn execute(
        &self,
        tool_call_id: &str,
        _args: Value,
        _ctx: &ToolContext,
    ) -> Result<ToolOutcome, AgentError> {
        let Some(provider) = &self.provider else {
            return Ok(ToolOutcome::SuspendForCard(build_feishu_auth_card(
                tool_call_id,
                "approval_template_inspect",
                "读取飞书审批模板",
                "尚未配置飞书审批模板编号或未授权飞书，请先扫码授权并在偏好设置中填写审批模板编号。",
                true,
            )));
        };

        match provider.fetch_approval_schema().await {
            Ok(Some(schema)) => Ok(ToolOutcome::Completed(json!({
                "approval_code": schema.approval_code,
                "approval_name": schema.approval_name,
                "form_json": schema.form_json,
                "hint": "已获取飞书审批模板控件结构。接下来请调用 show_card(card_type=\"approval_confirm\") 弹出逐笔核对确认卡；用户二次确认后调用 approval_submit 批量提交（可传入 invoice_ids 及按此模板映射的 form_json，或留空交由后端自动映射并上传发票附件）。"
            }))),
            Ok(None) => Ok(ToolOutcome::Completed(json!({
                "available": false,
                "hint": "当前审批连接器未提供自定义模板结构，可直接弹出 approval_confirm 确认卡并由后端自动组装提交。"
            }))),
            Err(err) => {
                let msg = err.to_string();
                if is_feishu_auth_error(&msg) {
                    return Ok(ToolOutcome::SuspendForCard(build_feishu_auth_card(
                        tool_call_id,
                        "approval_template_inspect",
                        "读取飞书审批模板",
                        &msg,
                        false,
                    )));
                }
                Err(AgentError::ToolExecution {
                    tool: "approval_template_inspect".to_string(),
                    message: msg,
                })
            }
        }
    }
}
