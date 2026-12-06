use std::sync::Arc;

use async_trait::async_trait;
use chrono::{Duration, NaiveDate, Utc};
use invoice_core::model::{InvoiceSource, MailSearchQuery};
use invoice_ingest::browser_fetch::focus_invoice_text;
use serde_json::{Value, json};

use crate::agui::AgUiCard;
use crate::error::AgentError;
use crate::tool::{AgentTool, ToolContext, ToolOutcome, ToolPermission, ToolSpec};
pub(crate) use crate::tools::feishu_auth::{build_feishu_auth_card, is_feishu_auth_error};

const DEFAULT_LOOKBACK_DAYS: i64 = 45;
const MAX_SEARCH_SPAN_DAYS: i64 = 180;
const DEFAULT_LIMIT: usize = 30;
const MAX_LIMIT: usize = 100;
const COMPOSITE_SEP: &str = "::";

struct EffectiveDateRange {
    after: NaiveDate,
    before: NaiveDate,
    defaulted_after: bool,
}

fn parse_opt_date(args: &Value, key: &str, tool: &str) -> Result<Option<NaiveDate>, AgentError> {
    let Some(raw) = args.get(key).and_then(Value::as_str) else {
        return Ok(None);
    };
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    NaiveDate::parse_from_str(trimmed, "%Y-%m-%d")
        .map(Some)
        .map_err(|_| AgentError::ToolExecution {
            tool: tool.to_string(),
            message: format!("invalid {key} '{trimmed}', expected YYYY-MM-DD"),
        })
}

fn resolve_date_range(args: &Value) -> Result<EffectiveDateRange, AgentError> {
    let today = Utc::now().date_naive();
    let before = parse_opt_date(args, "received_before", "mail_search")?.unwrap_or(today);
    let parsed_after = parse_opt_date(args, "received_after", "mail_search")?;
    let (after, defaulted_after) = match parsed_after {
        Some(d) => (d, false),
        None => (before - Duration::days(DEFAULT_LOOKBACK_DAYS), true),
    };
    if before < after {
        return Err(AgentError::ToolExecution {
            tool: "mail_search".to_string(),
            message: format!(
                "received_before ({before}) must not be earlier than received_after ({after})"
            ),
        });
    }
    let span_days = (before - after).num_days();
    if span_days > MAX_SEARCH_SPAN_DAYS {
        return Err(AgentError::ToolExecution {
            tool: "mail_search".to_string(),
            message: format!(
                "date range spans {span_days} days, exceeding max {MAX_SEARCH_SPAN_DAYS} days; split into smaller ranges"
            ),
        });
    }
    Ok(EffectiveDateRange {
        after,
        before,
        defaulted_after,
    })
}

fn encode_message_id(account_id: &str, raw_id: &str) -> String {
    format!("{account_id}{COMPOSITE_SEP}{raw_id}")
}

fn resolve_target_source<'a>(
    sources: &'a [Arc<dyn InvoiceSource>],
    composite_id: &'a str,
) -> Result<(&'a Arc<dyn InvoiceSource>, &'a str), AgentError> {
    if let Some((account_id, raw_id)) = composite_id.split_once(COMPOSITE_SEP)
        && let Some(src) = sources.iter().find(|s| s.account_id() == account_id)
    {
        return Ok((src, raw_id));
    }
    if sources.len() == 1 {
        return Ok((&sources[0], composite_id));
    }
    let available: Vec<String> = sources.iter().map(|s| s.account_id()).collect();
    Err(AgentError::ToolExecution {
        tool: "mail_read".to_string(),
        message: format!(
            "cannot route message_id '{composite_id}'; use the composite message_id returned by mail_search (available accounts: {})",
            available.join(", ")
        ),
    })
}

/// 列出当前已配置的所有邮箱来源（飞书邮箱、IMAP、POP3），供 Agent 决策定向查询
pub struct MailListAccountsTool {
    sources: Vec<Arc<dyn InvoiceSource>>,
}

impl std::fmt::Debug for MailListAccountsTool {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("MailListAccountsTool")
            .field("count", &self.sources.len())
            .finish()
    }
}

impl MailListAccountsTool {
    pub fn new(sources: Vec<Arc<dyn InvoiceSource>>) -> Self {
        Self { sources }
    }
}

#[async_trait]
impl AgentTool for MailListAccountsTool {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: "mail_list_accounts".to_string(),
            description: "列出当前已启用的全部邮箱账户（飞书企业邮箱、IMAP/POP3 个人或企业邮箱）及其文件夹能力".to_string(),
            parameters_schema: json!({
                "type": "object",
                "properties": {}
            }),
            permission: ToolPermission::ReadOnly,
        }
    }

    async fn execute(
        &self,
        _tool_call_id: &str,
        _args: Value,
        _ctx: &ToolContext,
    ) -> Result<ToolOutcome, AgentError> {
        let accounts: Vec<Value> = self.sources.iter().map(|src| json!(src.meta())).collect();
        Ok(ToolOutcome::Completed(json!({
            "count": accounts.len(),
            "accounts": accounts,
        })))
    }
}

pub struct MailSearchTool {
    sources: Vec<Arc<dyn InvoiceSource>>,
}

impl std::fmt::Debug for MailSearchTool {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let names: Vec<String> = self.sources.iter().map(|s| s.account_id()).collect();
        f.debug_struct("MailSearchTool")
            .field("sources", &names)
            .finish()
    }
}

impl MailSearchTool {
    pub fn new(source: Arc<dyn InvoiceSource>) -> Self {
        Self {
            sources: vec![source],
        }
    }

    pub fn new_optional(source: Option<Arc<dyn InvoiceSource>>) -> Self {
        Self {
            sources: source.into_iter().collect(),
        }
    }

    pub fn new_multi(sources: Vec<Arc<dyn InvoiceSource>>) -> Self {
        Self { sources }
    }

    fn select_targets(
        &self,
        account_id: Option<&str>,
    ) -> Result<Vec<Arc<dyn InvoiceSource>>, AgentError> {
        let Some(target) = account_id.map(str::trim).filter(|s| !s.is_empty()) else {
            return Ok(self.sources.clone());
        };
        let matched: Vec<Arc<dyn InvoiceSource>> = self
            .sources
            .iter()
            .filter(|s| s.account_id() == target)
            .cloned()
            .collect();
        if matched.is_empty() {
            let available: Vec<String> = self.sources.iter().map(|s| s.account_id()).collect();
            return Err(AgentError::ToolExecution {
                tool: "mail_search".to_string(),
                message: format!(
                    "unknown mail account_id '{target}' (available: {})",
                    available.join(", ")
                ),
            });
        }
        Ok(matched)
    }
}

enum SingleSourceOutcome {
    Ok(Vec<Value>),
    Warning(String),
    FeishuAuthCard(AgUiCard),
}

async fn search_single_source(
    src: &Arc<dyn InvoiceSource>,
    query_base: &MailSearchQuery,
    tool_call_id: &str,
    single_target: bool,
    warnings: &mut Vec<String>,
) -> SingleSourceOutcome {
    let acc_id = src.account_id();
    let effective_folder = if src.supports_folders() {
        query_base.folder.clone().or_else(|| src.default_folder())
    } else {
        if query_base.folder.is_some() {
            warnings.push(format!(
                "{}（{}）使用 POP3 仅支持 INBOX，已自动忽略文件夹筛选。",
                src.label(),
                acc_id
            ));
        }
        None
    };
    let query = MailSearchQuery {
        folder: effective_folder,
        query: query_base.query.clone(),
        received_after: query_base.received_after,
        received_before: query_base.received_before,
        limit: query_base.limit,
    };
    match src.search_messages(&query).await {
        Ok(items) => {
            let mapped = items
                .into_iter()
                .map(|mut item| {
                    item.message_id = encode_message_id(&acc_id, &item.message_id);
                    json!({
                        "account_id": acc_id,
                        "account_label": src.label(),
                        "message_id": item.message_id,
                        "folder": item.folder,
                        "subject": item.subject,
                        "sender": item.sender,
                        "received_at": item.received_at,
                        "has_attachments": item.has_attachments,
                    })
                })
                .collect();
            SingleSourceOutcome::Ok(mapped)
        }
        Err(err) => {
            let msg = err.to_string();
            if single_target && src.provider() == "feishu" && is_feishu_auth_error(&msg) {
                return SingleSourceOutcome::FeishuAuthCard(build_feishu_auth_card(
                    tool_call_id,
                    "mail_search",
                    "同步企业邮箱发票",
                    &msg,
                    false,
                ));
            }
            SingleSourceOutcome::Warning(format!("{}（{}）检索失败：{msg}", src.label(), acc_id))
        }
    }
}

#[async_trait]
impl AgentTool for MailSearchTool {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: "mail_search".to_string(),
            description: "按收件时间范围、文件夹和关键词检索已配置邮箱（飞书/IMAP/POP3）的发票邮件摘要。必须传入合理的收件起始日期 received_after；整理某月报销时请按宽搜严滤原则适当放宽截止日以覆盖跨月补开发票。仅当用户要求同步或检索邮箱时调用。".to_string(),
            parameters_schema: json!({
                "type": "object",
                "required": ["received_after"],
                "properties": {
                    "received_after": {
                        "type": "string",
                        "description": "必填，起始收件日期 YYYY-MM-DD（单次查询跨度上限 180 天）"
                    },
                    "received_before": {
                        "type": "string",
                        "description": "可选，截止收件日期 YYYY-MM-DD（默认今天；整理上月报销建议覆盖到次月上旬）"
                    },
                    "account_id": {
                        "type": "string",
                        "description": "可选，定向检索指定邮箱账户 ID（不传则聚合搜索所有已启用邮箱）"
                    },
                    "folder": {
                        "type": "string",
                        "description": "可选，文件夹名称（如 INBOX、发票）；POP3 账户仅支持 INBOX 时会自动兼容"
                    },
                    "query": {
                        "type": "string",
                        "description": "可选，主题或发件人关键词（如 发票、行程单、12306、滴滴）"
                    },
                    "limit": {
                        "type": "integer",
                        "description": "可选，每个邮箱最多返回的邮件条数（默认 30，上限 100）"
                    }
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
        if self.sources.is_empty() {
            return Err(AgentError::ToolExecution {
                tool: "mail_search".to_string(),
                message: "当前未配置任何邮箱来源，请在设置中连接飞书邮箱或添加 IMAP/POP3 邮箱。"
                    .to_string(),
            });
        }

        let range = resolve_date_range(&args)?;
        let limit = args
            .get("limit")
            .and_then(Value::as_u64)
            .and_then(|n| usize::try_from(n).ok())
            .unwrap_or(DEFAULT_LIMIT)
            .clamp(1, MAX_LIMIT);
        let query_base = MailSearchQuery {
            folder: args.get("folder").and_then(Value::as_str).map(String::from),
            query: args.get("query").and_then(Value::as_str).map(String::from),
            received_after: Some(range.after),
            received_before: Some(range.before),
            limit,
        };
        let targets = self.select_targets(args.get("account_id").and_then(Value::as_str))?;

        let mut messages = Vec::new();
        let mut warnings = Vec::new();
        let mut scanned_accounts = Vec::new();

        for src in &targets {
            match search_single_source(
                src,
                &query_base,
                tool_call_id,
                targets.len() == 1,
                &mut warnings,
            )
            .await
            {
                SingleSourceOutcome::Ok(mut items) => {
                    scanned_accounts.push(src.account_id());
                    messages.append(&mut items);
                }
                SingleSourceOutcome::Warning(w) => warnings.push(w),
                SingleSourceOutcome::FeishuAuthCard(card) => {
                    return Ok(ToolOutcome::SuspendForCard(card));
                }
            }
        }

        if scanned_accounts.is_empty() && !warnings.is_empty() {
            return Err(AgentError::ToolExecution {
                tool: "mail_search".to_string(),
                message: warnings.join("；"),
            });
        }

        Ok(ToolOutcome::Completed(json!({
            "count": messages.len(),
            "effective_date_range": {
                "received_after": range.after.to_string(),
                "received_before": range.before.to_string(),
                "defaulted_after": range.defaulted_after,
            },
            "scanned_accounts": scanned_accounts,
            "warnings": warnings,
            "messages": messages,
        })))
    }
}

pub struct MailReadTool {
    sources: Vec<Arc<dyn InvoiceSource>>,
}

impl std::fmt::Debug for MailReadTool {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let names: Vec<String> = self.sources.iter().map(|s| s.account_id()).collect();
        f.debug_struct("MailReadTool")
            .field("sources", &names)
            .finish()
    }
}

impl MailReadTool {
    pub fn new(source: Arc<dyn InvoiceSource>) -> Self {
        Self {
            sources: vec![source],
        }
    }

    pub fn new_optional(source: Option<Arc<dyn InvoiceSource>>) -> Self {
        Self {
            sources: source.into_iter().collect(),
        }
    }

    pub fn new_multi(sources: Vec<Arc<dyn InvoiceSource>>) -> Self {
        Self { sources }
    }
}

#[async_trait]
impl AgentTool for MailReadTool {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: "mail_read".to_string(),
            description: "读取单封邮件的附件清单与白名单云端发票短链（支持飞书/IMAP/POP3，请直接传入 mail_search 返回的 message_id）".to_string(),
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
        if self.sources.is_empty() {
            return Err(AgentError::ToolExecution {
                tool: "mail_read".to_string(),
                message: "当前未配置任何邮箱来源，请在设置中连接飞书邮箱或添加 IMAP/POP3 邮箱。"
                    .to_string(),
            });
        }

        let composite_id = args
            .get("message_id")
            .and_then(Value::as_str)
            .ok_or_else(|| AgentError::ToolExecution {
                tool: "mail_read".to_string(),
                message: "missing message_id".to_string(),
            })?;

        let (source, raw_id) = resolve_target_source(&self.sources, composite_id)?;

        match source.read_message(raw_id).await {
            Ok(detail) => Ok(ToolOutcome::Completed(json!({
                "account_id": source.account_id(),
                "account_label": source.label(),
                "summary": detail.summary,
                "attachments": detail.attachments,
                "whitelisted_links": detail.extracted_links,
                "has_untrusted_body": detail.untrusted_snippet.is_some(),
                "untrusted_preview": detail.attachments.is_empty().then(|| detail.untrusted_snippet.as_deref().map(str::trim).filter(|s| !s.is_empty()).map(|s| focus_invoice_text(s, 500))).flatten(),
            }))),
            Err(err) => {
                let msg = err.to_string();
                if source.provider() == "feishu" && is_feishu_auth_error(&msg) {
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
                    message: format!(
                        "{}（{}）读取失败：{msg}",
                        source.label(),
                        source.account_id()
                    ),
                })
            }
        }
    }
}
