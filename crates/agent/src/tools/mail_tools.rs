use std::sync::Arc;

use async_trait::async_trait;
use chrono::NaiveDate;
use invoice_core::model::{InvoiceSource, MailSearchQuery};
use serde_json::{Value, json};

use crate::agui::{AgUiCard, CardType};
use crate::error::AgentError;
use crate::tool::{AgentTool, ToolContext, ToolOutcome, ToolPermission, ToolSpec};

const FEISHU_AUTH_ERROR_MARKERS: &[&str] = &[
    "20064",
    "20063",
    "20026",
    "20027",
    "20003",
    "20004",
    "20005",
    "99991663",
    "99991668",
    "99991671",
    "99991672",
    "99991677",
    "401",
    "403",
    "unauthorized",
    "not authenticated",
    "access_denied",
    "invalid_grant",
    "token",
    "permission",
    "未授权",
    "未连接",
    "过期",
];

pub(crate) fn is_feishu_auth_error(msg: &str) -> bool {
    let lower = msg.to_ascii_lowercase();
    FEISHU_AUTH_ERROR_MARKERS
        .iter()
        .any(|marker| lower.contains(marker))
}

fn extract_error_code(msg: &str) -> Option<String> {
    let marker = "code ";
    let idx = msg.find(marker)?;
    let rest = &msg[idx + marker.len()..];
    let digits: String = rest.chars().take_while(char::is_ascii_digit).collect();
    if digits.is_empty() {
        None
    } else {
        Some(digits)
    }
}

pub(crate) fn build_feishu_auth_card(
    tool_call_id: &str,
    failed_tool: &str,
    scope_label: &str,
    reason: &str,
    not_connected: bool,
) -> AgUiCard {
    let title = if not_connected {
        format!("连接飞书以{scope_label}")
    } else {
        format!("飞书授权已失效，请扫码重新连接以{scope_label}")
    };
    AgUiCard {
        card_id: format!("card_feishu_auth_{tool_call_id}"),
        tool_call_id: tool_call_id.to_string(),
        card_type: CardType::FeishuAuth,
        title,
        payload: json!({
            "failedTool": failed_tool,
            "scopeLabel": scope_label,
            "reason": reason,
            "errorCode": extract_error_code(reason),
            "notConnected": not_connected,
            "autoStartQr": true,
        }),
    }
}

pub struct MailSearchTool {
    source: Option<Arc<dyn InvoiceSource>>,
}

impl std::fmt::Debug for MailSearchTool {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("MailSearchTool")
            .field("source", &self.source.as_ref().map(|s| s.name()))
            .finish()
    }
}

impl MailSearchTool {
    pub fn new(source: Arc<dyn InvoiceSource>) -> Self {
        Self {
            source: Some(source),
        }
    }

    pub fn new_optional(source: Option<Arc<dyn InvoiceSource>>) -> Self {
        Self { source }
    }
}

#[async_trait]
impl AgentTool for MailSearchTool {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: "mail_search".to_string(),
            description: "按文件夹、时间段和关键词检索企业邮箱发票邮件摘要（仅当用户明确要求同步或检索企业邮箱时调用；处理本地上传文件或普通问答时不要调用；令牌失效时自动弹出飞书扫码授权卡）".to_string(),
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
        tool_call_id: &str,
        args: Value,
        _ctx: &ToolContext,
    ) -> Result<ToolOutcome, AgentError> {
        let Some(source) = &self.source else {
            return Ok(ToolOutcome::SuspendForCard(build_feishu_auth_card(
                tool_call_id,
                "mail_search",
                "同步企业邮箱发票",
                "尚未连接飞书企业邮箱，请扫码完成授权后自动继续同步。",
                true,
            )));
        };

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

        match source.search_messages(&query).await {
            Ok(items) => Ok(ToolOutcome::Completed(json!({
                "count": items.len(),
                "messages": items,
            }))),
            Err(err) => {
                let msg = err.to_string();
                if is_feishu_auth_error(&msg) {
                    return Ok(ToolOutcome::SuspendForCard(build_feishu_auth_card(
                        tool_call_id,
                        "mail_search",
                        "同步企业邮箱发票",
                        &msg,
                        false,
                    )));
                }
                Err(AgentError::ToolExecution {
                    tool: "mail_search".to_string(),
                    message: msg,
                })
            }
        }
    }
}

pub struct MailReadTool {
    source: Option<Arc<dyn InvoiceSource>>,
}

impl std::fmt::Debug for MailReadTool {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("MailReadTool")
            .field("source", &self.source.as_ref().map(|s| s.name()))
            .finish()
    }
}

impl MailReadTool {
    pub fn new(source: Arc<dyn InvoiceSource>) -> Self {
        Self {
            source: Some(source),
        }
    }

    pub fn new_optional(source: Option<Arc<dyn InvoiceSource>>) -> Self {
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
        tool_call_id: &str,
        args: Value,
        _ctx: &ToolContext,
    ) -> Result<ToolOutcome, AgentError> {
        let Some(source) = &self.source else {
            return Ok(ToolOutcome::SuspendForCard(build_feishu_auth_card(
                tool_call_id,
                "mail_read",
                "读取企业邮箱附件",
                "尚未连接飞书企业邮箱，请扫码完成授权后自动继续读取。",
                true,
            )));
        };

        let message_id = args
            .get("message_id")
            .and_then(Value::as_str)
            .ok_or_else(|| AgentError::ToolExecution {
                tool: "mail_read".to_string(),
                message: "missing message_id".to_string(),
            })?;

        match source.read_message(message_id).await {
            Ok(detail) => Ok(ToolOutcome::Completed(json!({
                "summary": detail.summary,
                "attachments": detail.attachments,
                "whitelisted_links": detail.extracted_links,
                "has_untrusted_body": detail.untrusted_snippet.is_some(),
            }))),
            Err(err) => {
                let msg = err.to_string();
                if is_feishu_auth_error(&msg) {
                    return Ok(ToolOutcome::SuspendForCard(build_feishu_auth_card(
                        tool_call_id,
                        "mail_read",
                        "读取企业邮箱附件",
                        &msg,
                        false,
                    )));
                }
                Err(AgentError::ToolExecution {
                    tool: "mail_read".to_string(),
                    message: msg,
                })
            }
        }
    }
}
