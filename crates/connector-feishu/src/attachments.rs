use std::path::{Path, PathBuf};

use serde::Deserialize;

use crate::auth::FeishuAuth;
use crate::error::FeishuError;

const MAX_ATTACHMENT_BYTES: usize = 20 * 1024 * 1024;

#[derive(Debug, Deserialize)]
struct ApiEnvelope<T> {
    code: i64,
    #[serde(default)]
    msg: String,
    data: Option<T>,
}

#[derive(Debug, Deserialize)]
struct DownloadUrlsData {
    #[serde(default)]
    download_urls: Vec<DownloadUrlItem>,
}

#[derive(Debug, Deserialize)]
struct DownloadUrlItem {
    attachment_id: String,
    download_url: String,
}

fn sanitize_filename(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| match c {
            '/' | '\\' | '\0' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '_',
            _ => c,
        })
        .collect();
    if cleaned.trim().is_empty() {
        "attachment.bin".to_string()
    } else {
        cleaned
    }
}

fn sanitize_message_dir(message_id: &str) -> String {
    let cleaned: String = message_id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .take(24)
        .collect();
    if cleaned.is_empty() {
        "msg".to_string()
    } else {
        cleaned
    }
}

/// 批量获取飞书邮件附件临时下载链接并按邮件 ID 隔离目录安全落盘（防止多封滴滴邮件同名附件覆盖，限制单文件 <= 20 MB）
pub async fn download_message_attachments(
    auth: &FeishuAuth,
    token: &str,
    message_id: &str,
    attachments: &[(String, String)],
    download_dir: &Path,
) -> Result<Vec<(String, PathBuf)>, FeishuError> {
    if attachments.is_empty() {
        return Ok(Vec::new());
    }
    let msg_dir = download_dir.join(sanitize_message_dir(message_id));
    if let Err(e) = std::fs::create_dir_all(&msg_dir) {
        return Err(FeishuError::InvalidResponse(format!(
            "failed to create attachment dir: {e}"
        )));
    }

    let url = format!(
        "{}/open-apis/mail/v1/user_mailboxes/me/messages/{message_id}/attachments/download_url",
        auth.base_url()
    );
    let query: Vec<(&str, &str)> = attachments
        .iter()
        .map(|(id, _)| ("attachment_ids", id.as_str()))
        .collect();

    let env: ApiEnvelope<DownloadUrlsData> = auth
        .http()
        .get(url)
        .bearer_auth(token)
        .query(&query)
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

    let mut saved = Vec::new();
    for item in env
        .data
        .unwrap_or(DownloadUrlsData {
            download_urls: Vec::new(),
        })
        .download_urls
    {
        let filename = attachments
            .iter()
            .find(|(id, _)| id == &item.attachment_id)
            .map_or("attachment.bin", |(_, f)| f.as_str());
        let bytes = auth
            .http()
            .get(&item.download_url)
            .send()
            .await?
            .bytes()
            .await?;
        if bytes.len() > MAX_ATTACHMENT_BYTES {
            continue;
        }
        let target = msg_dir.join(sanitize_filename(filename));
        if std::fs::write(&target, &bytes).is_ok() {
            saved.push((item.attachment_id, target));
        }
    }

    Ok(saved)
}
