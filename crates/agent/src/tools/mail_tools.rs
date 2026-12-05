use std::sync::Arc;

use async_trait::async_trait;
use chrono::NaiveDate;
use invoice_core::model::{InvoiceSource, MailSearchQuery};
use serde_json::{Value, json};

use crate::error::AgentError;
use crate::tool::{AgentTool, ToolContext, ToolOutcome, ToolPermission, ToolSpec};

pub struct MailSearchTool {
    source: Arc<dyn InvoiceSource>,
}

impl std::fmt::Debug for MailSearchTool {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("MailSearchTool")
            .field("source", &self.source.name())
            .finish()
    }
}

impl MailSearchTool {
    pub fn new(source: Arc<dyn InvoiceSource>) -> Self {
        Self { source }
    }
}

#[async_trait]
impl AgentTool for MailSearchTool {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: "mail_search".to_string(),
            description: "按文件夹、时间段和关键词检索邮箱发票邮件摘要".to_string(),
            parameters_schema: json!({
                "type": "object",
                "properties": {
                    "folder": { "type": "string" },
                    "query": { "type": "string" },
                    "received_after": { "type": "string", "description": "YYYY-MM-DD" },
                    "received_before": { "type": "string", "description": "YYYY-MM-DD" },
                    "limit": { "type": "integer" }
                }
            }),
            permission: ToolPermission::ExternalRead,
        }
    }

    async fn execute(
        &self,
        _tool_call_id: &str,
        args: Value,
        _ctx: &ToolContext,
    ) -> Result<ToolOutcome, AgentError> {
        let query = MailSearchQuery {
            folder: args.get("folder").and_then(Value::as_str).map(String::from),
            query: args.get("query").and_then(Value::as_str).map(String::from),
            received_after: args
                .get("received_after")
                .and_then(Value::as_str)
                .and_then(|s| NaiveDate::parse_from_str(s, "%Y-%m-%d").ok()),
            received_before: args
                .get("received_before")
                .and_then(Value::as_str)
                .and_then(|s| NaiveDate::parse_from_str(s, "%Y-%m-%d").ok()),
            limit: args
                .get("limit")
                .and_then(Value::as_u64)
                .and_then(|n| usize::try_from(n).ok())
                .unwrap_or(30),
        };

        let items =
            self.source
                .search_messages(&query)
                .await
                .map_err(|e| AgentError::ToolExecution {
                    tool: "mail_search".to_string(),
                    message: e.to_string(),
                })?;

        Ok(ToolOutcome::Completed(json!({
            "count": items.len(),
            "messages": items,
        })))
    }
}

pub struct MailReadTool {
    source: Arc<dyn InvoiceSource>,
}

impl std::fmt::Debug for MailReadTool {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("MailReadTool")
            .field("source", &self.source.name())
            .finish()
    }
}

impl MailReadTool {
    pub fn new(source: Arc<dyn InvoiceSource>) -> Self {
        Self { source }
    }
}

#[async_trait]
impl AgentTool for MailReadTool {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: "mail_read".to_string(),
            description: "读取单封邮件的附件清单与白名单云端发票短链".to_string(),
            parameters_schema: json!({
                "type": "object",
                "required": ["message_id"],
                "properties": { "message_id": { "type": "string" } }
            }),
            permission: ToolPermission::ExternalRead,
        }
    }

    async fn execute(
        &self,
        _tool_call_id: &str,
        args: Value,
        _ctx: &ToolContext,
    ) -> Result<ToolOutcome, AgentError> {
        let message_id = args
            .get("message_id")
            .and_then(Value::as_str)
            .ok_or_else(|| AgentError::ToolExecution {
                tool: "mail_read".to_string(),
                message: "missing message_id".to_string(),
            })?;

        let detail =
            self.source
                .read_message(message_id)
                .await
                .map_err(|e| AgentError::ToolExecution {
                    tool: "mail_read".to_string(),
                    message: e.to_string(),
                })?;

        // CaMeL 隔离：主控仅接收结构化附件清单与白名单短链，不裸传完整不可信邮件正文
        Ok(ToolOutcome::Completed(json!({
            "summary": detail.summary,
            "attachments": detail.attachments,
            "whitelisted_links": detail.extracted_links,
            "has_untrusted_body": detail.untrusted_snippet.is_some(),
        })))
    }
}
