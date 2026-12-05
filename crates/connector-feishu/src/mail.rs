use std::sync::Arc;

use async_trait::async_trait;
use chrono::{DateTime, Utc};
use invoice_core::model::{InvoiceSource, MailDetail, MailSearchQuery, MailSummary, RawAttachment};
use invoice_ingest::url_guard::extract_whitelisted_links;
use serde::Deserialize;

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

#[derive(Debug, Deserialize)]
struct MessagesData {
    #[serde(default)]
    items: Vec<MessageListItem>,
}

#[derive(Debug, Deserialize)]
struct MessageListItem {
    message_id: String,
    #[serde(default)]
    folder_id: String,
    #[serde(default)]
    subject: String,
    #[serde(default)]
    sender: String,
    #[serde(default)]
    internal_date_ms: i64,
    #[serde(default)]
    has_attachments: bool,
}

#[derive(Debug, Deserialize)]
struct MessageDetailData {
    message: MessageDetailBody,
}

#[derive(Debug, Deserialize)]
struct MessageDetailBody {
    message_id: String,
    #[serde(default)]
    folder_id: String,
    #[serde(default)]
    subject: String,
    #[serde(default)]
    sender: String,
    #[serde(default)]
    internal_date_ms: i64,
    #[serde(default)]
    body_plain_text: String,
    #[serde(default)]
    attachments: Vec<FeishuAttachment>,
}

#[derive(Debug, Deserialize)]
struct FeishuAttachment {
    id: String,
    filename: String,
}

/// 纯 Rust 飞书邮箱连接器（实现 `InvoiceSource`，支持按文件夹/时间段/关键词自由检索）
#[derive(Debug)]
pub struct FeishuMailSource {
    auth: Arc<FeishuAuth>,
    allowed_download_domains: Vec<String>,
}

impl FeishuMailSource {
    pub fn new(auth: Arc<FeishuAuth>, allowed_download_domains: Vec<String>) -> Self {
        Self {
            auth,
            allowed_download_domains,
        }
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
}

fn ms_to_utc(ms: i64) -> DateTime<Utc> {
    DateTime::from_timestamp_millis(ms).unwrap_or(DateTime::UNIX_EPOCH)
}

#[async_trait]
impl InvoiceSource for FeishuMailSource {
    fn name(&self) -> &'static str {
        "feishu_mail"
    }

    async fn search_messages(&self, query: &MailSearchQuery) -> anyhow::Result<Vec<MailSummary>> {
        let token = self.auth.valid_access_token(Utc::now()).await?;
        let folder_id = match &query.folder {
            Some(name) if !name.trim().is_empty() => {
                Some(self.resolve_folder_id(&token, name).await?)
            }
            _ => None,
        };

        let url = format!(
            "{}/open-apis/mail/v1/user_mailboxes/me/messages",
            self.auth.base_url()
        );
        let mut req = self.auth.http().get(url).bearer_auth(&token);
        if let Some(fid) = &folder_id {
            req = req.query(&[("folder_id", fid.as_str())]);
        }

        let env: ApiEnvelope<MessagesData> = req.send().await?.json().await?;
        if env.code != 0 {
            return Err(FeishuError::Api {
                code: env.code,
                msg: env.msg,
            }
            .into());
        }

        let kw = query.query.as_deref().map(str::to_ascii_lowercase);
        let limit = if query.limit == 0 { 50 } else { query.limit };

        let filtered = env
            .data
            .unwrap_or(MessagesData { items: Vec::new() })
            .items
            .into_iter()
            .map(|item| MailSummary {
                message_id: item.message_id,
                folder: item.folder_id,
                subject: item.subject,
                sender: item.sender,
                received_at: ms_to_utc(item.internal_date_ms),
                has_attachments: item.has_attachments,
            })
            .filter(|m| {
                let d = m.received_at.date_naive();
                query.received_after.is_none_or(|after| d >= after)
                    && query.received_before.is_none_or(|before| d <= before)
                    && kw.as_ref().is_none_or(|k| {
                        m.subject.to_ascii_lowercase().contains(k)
                            || m.sender.to_ascii_lowercase().contains(k)
                    })
            })
            .take(limit)
            .collect();

        Ok(filtered)
    }

    async fn read_message(&self, message_id: &str) -> anyhow::Result<MailDetail> {
        let token = self.auth.valid_access_token(Utc::now()).await?;
        let url = format!(
            "{}/open-apis/mail/v1/user_mailboxes/me/messages/{message_id}",
            self.auth.base_url()
        );
        let env: ApiEnvelope<MessageDetailData> = self
            .auth
            .http()
            .get(url)
            .bearer_auth(&token)
            .send()
            .await?
            .json()
            .await?;

        if env.code != 0 {
            return Err(FeishuError::Api {
                code: env.code,
                msg: env.msg,
            }
            .into());
        }

        let msg = env
            .data
            .ok_or_else(|| FeishuError::InvalidResponse("missing message data".to_string()))?
            .message;
        let extracted_links =
            extract_whitelisted_links(&msg.body_plain_text, &self.allowed_download_domains);
        let attachments: Vec<RawAttachment> = msg
            .attachments
            .into_iter()
            .map(|att| RawAttachment {
                source_ref: format!("feishu_mail:{}:{}", msg.message_id, att.id),
                filename: att.filename,
                local_path: String::new(),
            })
            .collect();

        Ok(MailDetail {
            summary: MailSummary {
                message_id: msg.message_id,
                folder: msg.folder_id,
                subject: msg.subject,
                sender: msg.sender,
                received_at: ms_to_utc(msg.internal_date_ms),
                has_attachments: !attachments.is_empty(),
            },
            untrusted_snippet: Some(msg.body_plain_text),
            attachments,
            extracted_links,
        })
    }
}
