use std::path::PathBuf;
use std::sync::Arc;

use async_trait::async_trait;
use base64::Engine;
use base64::engine::general_purpose::{STANDARD, URL_SAFE, URL_SAFE_NO_PAD};
use chrono::{DateTime, Utc};
use invoice_core::model::{InvoiceSource, MailDetail, MailSearchQuery, MailSummary, RawAttachment};
use invoice_ingest::browser_fetch::strip_html_for_preview;
use invoice_ingest::url_guard::extract_whitelisted_links;
use serde::Deserialize;

use crate::attachments::download_message_attachments;
use crate::auth::FeishuAuth;
use crate::error::FeishuError;

#[derive(Debug, Deserialize)]
struct ApiEnvelope<T> {
    code: i64,
    #[serde(default)]
    msg: String,
    data: Option<T>,
}

#[derive(Debug, Deserialize)]
struct FoldersData {
    #[serde(default)]
    items: Vec<FolderItem>,
}

#[derive(Debug, Deserialize)]
struct FolderItem {
    id: String,
    name: String,
}

const MAX_FEISHU_MAIL_PAGES: usize = 10;

#[derive(Debug, Deserialize)]
struct MessageIdsData {
    #[serde(default)]
    items: Vec<String>,
    #[serde(default)]
    page_token: Option<String>,
    #[serde(default)]
    has_more: bool,
}

#[derive(Debug, Deserialize)]
struct MessageDetailData {
    message: MessageDetailBody,
}

#[derive(Debug, Default, Deserialize)]
struct MailAddress {
    #[serde(default)]
    mail_address: String,
    #[serde(default)]
    name: String,
}

#[derive(Debug, Deserialize)]
struct MessageDetailBody {
    message_id: String,
    #[serde(default)]
    folder_id: String,
    #[serde(default)]
    subject: String,
    #[serde(default)]
    head_from: MailAddress,
    #[serde(default)]
    internal_date: String,
    #[serde(default)]
    body_plain_text: String,
    #[serde(default)]
    body_html: String,
    #[serde(default)]
    attachments: Vec<FeishuAttachment>,
}

#[derive(Debug, Deserialize)]
struct FeishuAttachment {
    id: String,
    filename: String,
}

/// 纯 Rust 飞书邮箱连接器（实现 `InvoiceSource`，对齐真实飞书 Mail v1 `OpenAPI`）
#[derive(Debug)]
pub struct FeishuMailSource {
    auth: Arc<FeishuAuth>,
    allowed_download_domains: Vec<String>,
    download_dir: Option<PathBuf>,
}

impl FeishuMailSource {
    pub fn new(auth: Arc<FeishuAuth>, allowed_download_domains: Vec<String>) -> Self {
        Self {
            auth,
            allowed_download_domains,
            download_dir: None,
        }
    }

    #[must_use]
    pub fn with_download_dir(mut self, dir: PathBuf) -> Self {
        self.download_dir = Some(dir);
        self
    }

    async fn resolve_folder_id(
        &self,
        token: &str,
        folder_name: &str,
    ) -> Result<String, FeishuError> {
        let url = format!(
            "{}/open-apis/mail/v1/user_mailboxes/me/folders",
            self.auth.base_url()
        );
        let env: ApiEnvelope<FoldersData> = self
            .auth
            .http()
            .get(url)
            .bearer_auth(token)
            .send()
            .await?
            .json()
            .await?;

        if env.code != 0 {
            return Err(FeishuError::Api {
                code: env.code,
                msg: env.msg,
            });
        }
        let target = folder_name.trim().to_ascii_lowercase();
        env.data
            .unwrap_or(FoldersData { items: Vec::new() })
            .items
            .into_iter()
            .find(|f| f.name.trim().to_ascii_lowercase() == target || f.id == folder_name)
            .map(|f| f.id)
            .ok_or_else(|| FeishuError::InvalidResponse(format!("folder not found: {folder_name}")))
    }

    async fn fetch_message_body(
        &self,
        token: &str,
        message_id: &str,
    ) -> Result<MessageDetailBody, FeishuError> {
        let url = format!(
            "{}/open-apis/mail/v1/user_mailboxes/me/messages/{message_id}",
            self.auth.base_url()
        );
        let env: ApiEnvelope<MessageDetailData> = self
            .auth
            .http()
            .get(url)
            .bearer_auth(token)
            .send()
            .await?
            .json()
            .await?;

        if env.code != 0 {
            return Err(FeishuError::Api {
                code: env.code,
                msg: env.msg,
            });
        }
        env.data
            .map(|d| d.message)
            .ok_or_else(|| FeishuError::InvalidResponse("missing message data".to_string()))
    }

    async fn fetch_message_id_page(
        &self,
        token: &str,
        folder_id: &str,
        page_size: &str,
        page_token: Option<&str>,
    ) -> Result<MessageIdsData, FeishuError> {
        let url = format!(
            "{}/open-apis/mail/v1/user_mailboxes/me/messages",
            self.auth.base_url()
        );
        let mut params = vec![("page_size", page_size), ("folder_id", folder_id)];
        if let Some(pt) = page_token.filter(|s| !s.is_empty()) {
            params.push(("page_token", pt));
        }
        let env: ApiEnvelope<MessageIdsData> = self
            .auth
            .http()
            .get(url)
            .bearer_auth(token)
            .query(&params)
            .send()
            .await?
            .json()
            .await?;
        if env.code != 0 {
            return Err(FeishuError::Api {
                code: env.code,
                msg: env.msg,
            });
        }
        Ok(env.data.unwrap_or(MessageIdsData {
            items: Vec::new(),
            page_token: None,
            has_more: false,
        }))
    }
}

fn parse_ms_utc(raw: &str) -> DateTime<Utc> {
    raw.trim()
        .parse::<i64>()
        .ok()
        .and_then(DateTime::from_timestamp_millis)
        .unwrap_or(DateTime::UNIX_EPOCH)
}

fn decode_feishu_body(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    let decoded = URL_SAFE_NO_PAD
        .decode(trimmed)
        .or_else(|_| URL_SAFE.decode(trimmed))
        .or_else(|_| STANDARD.decode(trimmed));
    match decoded {
        Ok(bytes) => String::from_utf8(bytes).unwrap_or_else(|_| trimmed.to_string()),
        Err(_) => trimmed.to_string(),
    }
}

fn format_sender(addr: &MailAddress) -> String {
    if addr.name.is_empty() {
        addr.mail_address.clone()
    } else if addr.mail_address.is_empty() {
        addr.name.clone()
    } else {
        format!("{} <{}>", addr.name, addr.mail_address)
    }
}

#[async_trait]
impl InvoiceSource for FeishuMailSource {
    fn name(&self) -> &'static str {
        "feishu_mail"
    }

    fn account_id(&self) -> String {
        "feishu".to_string()
    }

    fn label(&self) -> String {
        "飞书企业邮箱".to_string()
    }

    fn provider(&self) -> &'static str {
        "feishu"
    }

    async fn search_messages(&self, query: &MailSearchQuery) -> anyhow::Result<Vec<MailSummary>> {
        let token = self.auth.valid_access_token(Utc::now()).await?;
        // 飞书 Mail v1 /messages 接口强制要求提供 folder_id 或 label_id，否则返回 code 4039；
        // 未指定目录时默认查系统收件箱 INBOX。
        let folder_id = match &query.folder {
            Some(name) if !name.trim().is_empty() => self.resolve_folder_id(&token, name).await?,
            _ => "INBOX".to_string(),
        };

        let limit = if query.limit == 0 { 20 } else { query.limit };
        let page_size = limit.min(20).to_string();
        let kw = query.query.as_deref().map(str::to_ascii_lowercase);
        let mut results = Vec::new();
        let mut page_token: Option<String> = None;

        for _ in 0..MAX_FEISHU_MAIL_PAGES {
            let page = self
                .fetch_message_id_page(&token, &folder_id, &page_size, page_token.as_deref())
                .await?;
            if page.items.is_empty() {
                break;
            }
            let mut page_has_recent = false;
            for id in page.items {
                let msg = self.fetch_message_body(&token, &id).await?;
                let summary = MailSummary {
                    message_id: msg.message_id,
                    folder: msg.folder_id,
                    subject: msg.subject,
                    sender: format_sender(&msg.head_from),
                    received_at: parse_ms_utc(&msg.internal_date),
                    has_attachments: !msg.attachments.is_empty(),
                };
                let d = summary.received_at.date_naive();
                if query.received_after.is_none_or(|a| d >= a) {
                    page_has_recent = true;
                }
                let date_ok = query.received_after.is_none_or(|a| d >= a)
                    && query.received_before.is_none_or(|b| d <= b);
                let kw_ok = kw.as_ref().is_none_or(|k| {
                    summary.subject.to_ascii_lowercase().contains(k)
                        || summary.sender.to_ascii_lowercase().contains(k)
                });
                if date_ok && kw_ok {
                    results.push(summary);
                    if results.len() >= limit {
                        return Ok(results);
                    }
                }
            }
            if !page.has_more || page.page_token.is_none() || !page_has_recent {
                break;
            }
            page_token = page.page_token;
        }

        Ok(results)
    }

    async fn read_message(&self, message_id: &str) -> anyhow::Result<MailDetail> {
        let token = self.auth.valid_access_token(Utc::now()).await?;
        let msg = self.fetch_message_body(&token, message_id).await?;
        let plain = decode_feishu_body(&msg.body_plain_text);
        let html = decode_feishu_body(&msg.body_html);
        let combined = format!("{plain}\n{html}");
        let extracted_links = extract_whitelisted_links(&combined, &self.allowed_download_domains);

        let mut saved_paths = std::collections::HashMap::new();
        if let Some(dir) = &self.download_dir {
            let pairs: Vec<(String, String)> = msg
                .attachments
                .iter()
                .map(|a| (a.id.clone(), a.filename.clone()))
                .collect();
            if let Ok(saved) =
                download_message_attachments(&self.auth, &token, &msg.message_id, &pairs, dir).await
            {
                for (id, path) in saved {
                    saved_paths.insert(id, path.display().to_string());
                }
            }
        }

        let attachments: Vec<RawAttachment> = msg
            .attachments
            .into_iter()
            .map(|att| {
                let local_path = saved_paths.remove(&att.id).unwrap_or_default();
                RawAttachment {
                    source_ref: format!("feishu_mail:{}:{}", msg.message_id, att.id),
                    filename: att.filename,
                    local_path,
                }
            })
            .collect();

        let snippet = if plain.trim().is_empty() && !html.trim().is_empty() {
            strip_html_for_preview(&html)
        } else {
            plain
        };

        Ok(MailDetail {
            summary: MailSummary {
                message_id: msg.message_id,
                folder: msg.folder_id,
                subject: msg.subject,
                sender: format_sender(&msg.head_from),
                received_at: parse_ms_utc(&msg.internal_date),
                has_attachments: !attachments.is_empty(),
            },
            untrusted_snippet: Some(snippet),
            attachments,
            extracted_links,
        })
    }
}
