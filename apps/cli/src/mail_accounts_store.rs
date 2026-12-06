use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use invoice_connector_mail::GenericMailSource;
use invoice_core::model::{
    AppConfig, InvoiceSource, MailAccountConfig, MailProtocol, default_allowed_download_domains,
};
use serde::{Deserialize, Serialize};

use crate::settings_store::mask_secret;

/// 前端展示用的脱敏邮箱账户 DTO（绝不向前端回传明文密码/授权码）
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MailAccountDto {
    pub id: String,
    pub label: String,
    pub protocol: MailProtocol,
    pub host: String,
    pub port: u16,
    pub use_tls: bool,
    pub username: String,
    pub has_password: bool,
    pub password_masked: String,
    pub default_folder: Option<String>,
    pub enabled: bool,
}

/// 前端提交的邮箱账户更新项（password 留空时保留原密码）
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MailAccountUpdate {
    pub id: String,
    pub label: String,
    pub protocol: MailProtocol,
    pub host: String,
    pub port: u16,
    #[serde(default = "default_true")]
    pub use_tls: bool,
    pub username: String,
    #[serde(default)]
    pub password: Option<String>,
    #[serde(default)]
    pub default_folder: Option<String>,
    #[serde(default = "default_true")]
    pub enabled: bool,
}

const fn default_true() -> bool {
    true
}

/// 由 `feishu_token_path` 推导出同目录下的本地私有邮箱配置文件路径
pub fn mail_accounts_path_from(feishu_token_path: &Path) -> PathBuf {
    feishu_token_path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .map_or_else(
            || PathBuf::from("data/mail_accounts.json"),
            |dir| dir.join("mail_accounts.json"),
        )
}

pub fn load_mail_accounts(path: &Path) -> Vec<MailAccountConfig> {
    let Ok(raw) = std::fs::read_to_string(path) else {
        return Vec::new();
    };
    serde_json::from_str(&raw).unwrap_or_default()
}

pub fn to_mail_account_dtos(accounts: &[MailAccountConfig]) -> Vec<MailAccountDto> {
    accounts
        .iter()
        .map(|acc| MailAccountDto {
            id: acc.id.clone(),
            label: acc.label.clone(),
            protocol: acc.protocol,
            host: acc.host.clone(),
            port: acc.port,
            use_tls: acc.use_tls,
            username: acc.username.clone(),
            has_password: !acc.password.is_empty(),
            password_masked: mask_secret(&acc.password),
            default_folder: acc.default_folder.clone(),
            enabled: acc.enabled,
        })
        .collect()
}

fn normalize_account_id(raw: &str, idx: usize) -> String {
    let cleaned: String = raw
        .trim()
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '_' || c == '-' {
                c.to_ascii_lowercase()
            } else {
                '_'
            }
        })
        .collect();
    if cleaned.is_empty() || cleaned == "feishu" {
        format!("mail_{}", idx + 1)
    } else {
        cleaned
    }
}

pub fn save_mail_accounts_update(
    path: &Path,
    updates: &[MailAccountUpdate],
) -> anyhow::Result<Vec<MailAccountConfig>> {
    let existing = load_mail_accounts(path);
    let existing_passwords: HashMap<String, String> = existing
        .into_iter()
        .map(|acc| (acc.id, acc.password))
        .collect();

    let mut next = Vec::with_capacity(updates.len());
    for (idx, item) in updates.iter().enumerate() {
        let host = item.host.trim().to_string();
        let username = item.username.trim().to_string();
        if host.is_empty() || username.is_empty() {
            continue;
        }
        let id = normalize_account_id(&item.id, idx);
        let password = item
            .password
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(String::from)
            .or_else(|| existing_passwords.get(&id).cloned())
            .unwrap_or_default();
        let port = if item.port == 0 {
            item.protocol.default_port(item.use_tls)
        } else {
            item.port
        };
        let default_folder = item
            .default_folder
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(String::from);

        next.push(MailAccountConfig {
            id,
            label: if item.label.trim().is_empty() {
                username.clone()
            } else {
                item.label.trim().to_string()
            },
            protocol: item.protocol,
            host,
            port,
            use_tls: item.use_tls,
            username,
            password,
            default_folder,
            enabled: item.enabled,
        });
    }

    if let Some(parent) = path.parent()
        && !parent.as_os_str().is_empty()
    {
        std::fs::create_dir_all(parent)?;
    }
    let json = serde_json::to_string_pretty(&next)?;
    std::fs::write(path, json)?;
    Ok(next)
}

/// 将已启用的 IMAP/POP3 账户构建为 `InvoiceSource` 列表
pub fn build_generic_mail_sources(path: &Path, cfg: &AppConfig) -> Vec<Arc<dyn InvoiceSource>> {
    let domains = if cfg.allowed_download_domains.is_empty() {
        default_allowed_download_domains()
    } else {
        cfg.allowed_download_domains.clone()
    };
    let download_dir = PathBuf::from("data/attachments");

    load_mail_accounts(path)
        .into_iter()
        .filter(|acc| {
            acc.enabled
                && !acc.host.is_empty()
                && !acc.username.is_empty()
                && !acc.password.is_empty()
        })
        .map(|acc| {
            let src: Arc<dyn InvoiceSource> = Arc::new(
                GenericMailSource::new(acc, domains.clone())
                    .with_download_dir(download_dir.clone()),
            );
            src
        })
        .collect()
}

/// 解析测试连接用的临时账户配置（留空密码时复用已保存密码）
pub fn resolve_account_for_test(
    path: &Path,
    req: &MailAccountUpdate,
) -> anyhow::Result<MailAccountConfig> {
    let host = req.host.trim();
    let username = req.username.trim();
    if host.is_empty() || username.is_empty() {
        anyhow::bail!("请先填写邮件服务器地址和邮箱账号");
    }
    let existing = load_mail_accounts(path);
    let password = req
        .password
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from)
        .or_else(|| {
            existing
                .into_iter()
                .find(|a| a.id == req.id)
                .map(|a| a.password)
        })
        .unwrap_or_default();
    if password.is_empty() {
        anyhow::bail!("请填写邮箱授权码或密码后再测试连接");
    }
    let port = if req.port == 0 {
        req.protocol.default_port(req.use_tls)
    } else {
        req.port
    };
    Ok(MailAccountConfig {
        id: req.id.clone(),
        label: req.label.trim().to_string(),
        protocol: req.protocol,
        host: host.to_string(),
        port,
        use_tls: req.use_tls,
        username: username.to_string(),
        password,
        default_folder: req
            .default_folder
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(String::from),
        enabled: true,
    })
}
