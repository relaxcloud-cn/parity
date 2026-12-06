use std::path::Path;

use anyhow::Result;
use chrono::{DateTime, TimeZone, Utc};
use invoice_core::model::{MailDetail, MailSummary, RawAttachment};
use invoice_ingest::url_guard::extract_whitelisted_links;
use mail_parser::{Address, Message, MessageParser, MimeHeaders};

const MAX_SNIPPET_CHARS: usize = 4000;

fn format_sender(from: Option<&Address<'_>>) -> String {
    let Some(addr) = from.and_then(Address::first) else {
        return String::new();
    };
    let name = addr.name().map(str::trim).unwrap_or_default();
    let email = addr.address().map(str::trim).unwrap_or_default();
    match (name.is_empty(), email.is_empty()) {
        (true, true) => String::new(),
        (true, false) => email.to_string(),
        (false, true) => name.to_string(),
        (false, false) => format!("{name} <{email}>"),
    }
}

fn parse_received_at(msg: &Message<'_>) -> DateTime<Utc> {
    msg.date()
        .and_then(|d| Utc.timestamp_opt(d.to_timestamp(), 0).single())
        .unwrap_or_else(Utc::now)
}

fn header_indicates_attachments(raw_headers: &[u8]) -> bool {
    let lower = String::from_utf8_lossy(raw_headers).to_ascii_lowercase();
    lower.contains("multipart/mixed")
        || lower.contains("multipart/related")
        || lower.contains("application/pdf")
        || lower.contains("application/ofd")
}

/// 从邮件头字节解析轻量摘要（用于列表检索，避免拉取大附件）
pub fn parse_header_summary(
    raw_headers: &[u8],
    message_id: String,
    folder: String,
    fallback_received_at: Option<DateTime<Utc>>,
) -> MailSummary {
    let parsed = MessageParser::default().parse_headers(raw_headers);
    let subject = parsed
        .as_ref()
        .and_then(|m| m.subject())
        .map(str::trim)
        .unwrap_or_default()
        .to_string();
    let sender = parsed
        .as_ref()
        .map(|m| format_sender(m.from()))
        .unwrap_or_default();
    let received_at = parsed
        .as_ref()
        .and_then(|m| m.date())
        .and_then(|d| Utc.timestamp_opt(d.to_timestamp(), 0).single())
        .or(fallback_received_at)
        .unwrap_or_else(Utc::now);

    MailSummary {
        message_id,
        folder,
        subject,
        sender,
        received_at,
        has_attachments: header_indicates_attachments(raw_headers),
    }
}

fn sanitize_filename(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| match c {
            '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' | '\0' => '_',
            _ => c,
        })
        .collect();
    let trimmed = cleaned.trim().trim_matches('.');
    if trimmed.is_empty() {
        "attachment.bin".to_string()
    } else {
        trimmed.to_string()
    }
}

fn sanitize_id_segment(raw: &str) -> String {
    let cleaned: String = raw
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .take(40)
        .collect();
    if cleaned.is_empty() {
        "msg".to_string()
    } else {
        cleaned
    }
}

fn truncate_chars(text: &str, max_chars: usize) -> String {
    let mut out = String::new();
    for ch in text.chars().take(max_chars) {
        out.push(ch);
    }
    out
}

/// 解析完整 RFC822 邮件，提取附件并按白名单提取云端发票短链
pub fn parse_full_message(
    raw_rfc822: &[u8],
    message_id: String,
    folder: String,
    account_id: &str,
    allowed_download_domains: &[String],
    download_dir: Option<&Path>,
) -> Result<MailDetail> {
    let msg = MessageParser::default()
        .parse(raw_rfc822)
        .ok_or_else(|| anyhow::anyhow!("RFC822 邮件解析失败"))?;

    let plain = msg
        .body_text(0)
        .map(std::borrow::Cow::into_owned)
        .unwrap_or_default();
    let html = msg
        .body_html(0)
        .map(std::borrow::Cow::into_owned)
        .unwrap_or_default();
    let combined = format!("{plain}\n{html}");
    let extracted_links = extract_whitelisted_links(&combined, allowed_download_domains);

    if let Some(dir) = download_dir {
        std::fs::create_dir_all(dir)?;
    }

    let safe_acc = sanitize_id_segment(account_id);
    let safe_msg = sanitize_id_segment(&message_id);
    let mut attachments = Vec::new();

    for (idx, part) in msg.attachments().enumerate() {
        let filename = part
            .attachment_name()
            .map_or_else(|| format!("attachment_{idx}.bin"), sanitize_filename);
        let local_path = if let Some(dir) = download_dir {
            let target = dir.join(format!("{safe_acc}_{safe_msg}_{idx}_{filename}"));
            std::fs::write(&target, part.contents())?;
            target.display().to_string()
        } else {
            String::new()
        };
        attachments.push(RawAttachment {
            source_ref: format!("mail:{account_id}:{message_id}:{idx}"),
            filename,
            local_path,
        });
    }

    let summary = MailSummary {
        message_id,
        folder,
        subject: msg.subject().map(str::trim).unwrap_or_default().to_string(),
        sender: format_sender(msg.from()),
        received_at: parse_received_at(&msg),
        has_attachments: !attachments.is_empty(),
    };

    let snippet = if plain.trim().is_empty() {
        None
    } else {
        Some(truncate_chars(&plain, MAX_SNIPPET_CHARS))
    };

    Ok(MailDetail {
        summary,
        untrusted_snippet: snippet,
        attachments,
        extracted_links,
    })
}
