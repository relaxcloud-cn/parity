pub mod imap;
pub mod mime;
pub mod pop3;
pub mod transport;

use std::path::PathBuf;

use anyhow::Result;
use async_trait::async_trait;
use invoice_core::model::{
    InvoiceSource, MailAccountConfig, MailDetail, MailProtocol, MailSearchQuery, MailSummary,
};

use crate::imap::ImapClient;
use crate::mime::parse_full_message;
use crate::pop3::Pop3Client;
use crate::transport::connect;

/// 通用邮箱连接器（支持 IMAP 与 POP3，按账户配置动态选择协议）
#[derive(Debug, Clone)]
pub struct GenericMailSource {
    config: MailAccountConfig,
    allowed_download_domains: Vec<String>,
    download_dir: Option<PathBuf>,
}

impl GenericMailSource {
    pub fn new(config: MailAccountConfig, allowed_download_domains: Vec<String>) -> Self {
        Self {
            config,
            allowed_download_domains,
            download_dir: None,
        }
    }

    #[must_use]
    pub fn with_download_dir(mut self, dir: PathBuf) -> Self {
        self.download_dir = Some(dir);
        self
    }

    /// 校验网络连通性与登录凭证（用于 Settings 页面“测试连接”按钮）
    pub async fn test_connection(&self) -> Result<String> {
        let stream = connect(&self.config.host, self.config.port, self.config.use_tls).await?;
        match self.config.protocol {
            MailProtocol::Imap => {
                let mut client = ImapClient::connect_stream(stream).await?;
                client
                    .login(&self.config.username, &self.config.password)
                    .await?;
                let folder = self.effective_folder(None);
                client.examine(&folder).await?;
                client.logout().await;
                Ok(format!(
                    "IMAP 连接成功（{}，已验证文件夹 {folder}）",
                    self.config.host
                ))
            }
            MailProtocol::Pop3 => {
                let mut client = Pop3Client::connect_stream(stream).await?;
                client
                    .login(&self.config.username, &self.config.password)
                    .await?;
                let entries = client.uidl_list().await?;
                client.quit().await;
                Ok(format!(
                    "POP3 连接成功（{}，收件箱共 {} 封邮件）",
                    self.config.host,
                    entries.len()
                ))
            }
        }
    }

    fn effective_folder(&self, requested: Option<&str>) -> String {
        requested
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .or_else(|| {
                self.config
                    .default_folder
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
            })
            .unwrap_or("INBOX")
            .to_string()
    }
}

#[async_trait]
impl InvoiceSource for GenericMailSource {
    fn name(&self) -> &'static str {
        self.config.protocol.as_str()
    }

    fn account_id(&self) -> String {
        self.config.id.clone()
    }

    fn label(&self) -> String {
        if self.config.label.trim().is_empty() {
            self.config.username.clone()
        } else {
            self.config.label.clone()
        }
    }

    fn provider(&self) -> &'static str {
        self.config.protocol.as_str()
    }

    fn supports_folders(&self) -> bool {
        self.config.protocol == MailProtocol::Imap
    }

    fn default_folder(&self) -> Option<String> {
        if self.config.protocol == MailProtocol::Imap {
            self.config
                .default_folder
                .clone()
                .filter(|s| !s.trim().is_empty())
        } else {
            None
        }
    }

    async fn search_messages(&self, query: &MailSearchQuery) -> Result<Vec<MailSummary>> {
        let stream = connect(&self.config.host, self.config.port, self.config.use_tls).await?;
        match self.config.protocol {
            MailProtocol::Imap => {
                let mut client = ImapClient::connect_stream(stream).await?;
                client
                    .login(&self.config.username, &self.config.password)
                    .await?;
                let folder = self.effective_folder(query.folder.as_deref());
                let res = client.search_summaries(&folder, query).await;
                client.logout().await;
                res
            }
            MailProtocol::Pop3 => {
                let mut client = Pop3Client::connect_stream(stream).await?;
                client
                    .login(&self.config.username, &self.config.password)
                    .await?;
                let res = client.search_summaries(query).await;
                client.quit().await;
                res
            }
        }
    }

    async fn read_message(&self, message_id: &str) -> Result<MailDetail> {
        let stream = connect(&self.config.host, self.config.port, self.config.use_tls).await?;
        match self.config.protocol {
            MailProtocol::Imap => {
                let fallback_folder = self.effective_folder(None);
                let (folder, uid) = split_imap_id(message_id, &fallback_folder);
                let mut client = ImapClient::connect_stream(stream).await?;
                client
                    .login(&self.config.username, &self.config.password)
                    .await?;
                let raw = client.fetch_raw_message(folder, uid).await;
                client.logout().await;
                parse_full_message(
                    &raw?,
                    message_id.to_string(),
                    folder.to_string(),
                    &self.config.id,
                    &self.allowed_download_domains,
                    self.download_dir.as_deref(),
                )
            }
            MailProtocol::Pop3 => {
                let mut client = Pop3Client::connect_stream(stream).await?;
                client
                    .login(&self.config.username, &self.config.password)
                    .await?;
                let raw = client.fetch_raw_by_uidl(message_id).await;
                client.quit().await;
                parse_full_message(
                    &raw?,
                    message_id.to_string(),
                    "INBOX".to_string(),
                    &self.config.id,
                    &self.allowed_download_domains,
                    self.download_dir.as_deref(),
                )
            }
        }
    }
}

fn split_imap_id<'a>(message_id: &'a str, fallback_folder: &'a str) -> (&'a str, &'a str) {
    message_id
        .rsplit_once('/')
        .map_or((fallback_folder, message_id), |(folder, uid)| (folder, uid))
}
