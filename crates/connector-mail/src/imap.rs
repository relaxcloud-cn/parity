use std::time::Duration;

use anyhow::{Context as _, Result, bail};
use chrono::{Datelike, Duration as ChronoDuration, NaiveDate};
use invoice_core::model::{MailSearchQuery, MailSummary};
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt, BufReader};
use tokio::time::timeout;

use crate::mime::parse_header_summary;

const IO_TIMEOUT: Duration = Duration::from_secs(30);
const MAX_UID_SCAN: usize = 200;

/// 纯 Rust 异步 `IMAP4rev1` 客户端（支持 TLS 流与内存测试流）
#[derive(Debug)]
pub struct ImapClient<S> {
    reader: BufReader<S>,
    tag_seq: u32,
}

#[derive(Debug)]
struct ImapResponse {
    lines: Vec<String>,
    literals: Vec<(String, Vec<u8>)>,
    status_line: String,
}

impl<S: AsyncRead + AsyncWrite + Unpin> ImapClient<S> {
    pub async fn connect_stream(stream: S) -> Result<Self> {
        let mut client = Self {
            reader: BufReader::new(stream),
            tag_seq: 0,
        };
        let greeting = client.read_line().await?;
        if !greeting.starts_with("* OK") && !greeting.starts_with("* PREAUTH") {
            bail!("IMAP 握手失败：{greeting}");
        }
        Ok(client)
    }

    pub async fn login(&mut self, username: &str, password: &str) -> Result<()> {
        let cmd = format!(
            "LOGIN {} {}",
            quote_imap_string(username),
            quote_imap_string(password)
        );
        let resp = self.command(&cmd).await?;
        ensure_ok(&resp, "IMAP 登录失败（请检查邮箱账号与授权码）")?;
        // 兼容网易 163/126 等要求上报客户端 ID 的服务器，不支持时忽略
        let _ = self
            .command("ID (\"name\" \"invoice-agent\" \"version\" \"0.1.0\")")
            .await;
        Ok(())
    }

    pub async fn examine(&mut self, folder: &str) -> Result<()> {
        let encoded = encode_mutf7(folder);
        let cmd = format!("EXAMINE {}", quote_imap_string(&encoded));
        let resp = self.command(&cmd).await?;
        ensure_ok(&resp, &format!("无法打开文件夹 {folder}"))
    }

    pub async fn search_summaries(
        &mut self,
        folder: &str,
        query: &MailSearchQuery,
    ) -> Result<Vec<MailSummary>> {
        self.examine(folder).await?;
        let mut uids = self
            .uid_search_range(query.received_after, query.received_before)
            .await?;
        if uids.is_empty() {
            return Ok(Vec::new());
        }
        uids.sort_unstable();
        uids.reverse();
        uids.truncate(MAX_UID_SCAN);

        let limit = if query.limit == 0 { 30 } else { query.limit };
        let kw = query
            .query
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_ascii_lowercase);

        let mut results = Vec::new();
        for chunk in uids.chunks(40) {
            let fetched = self.uid_fetch_headers(chunk, folder).await?;
            for item in fetched {
                let d = item.received_at.date_naive();
                let date_ok = query.received_after.is_none_or(|a| d >= a)
                    && query.received_before.is_none_or(|b| d <= b);
                let kw_ok = kw.as_ref().is_none_or(|k| {
                    item.subject.to_ascii_lowercase().contains(k)
                        || item.sender.to_ascii_lowercase().contains(k)
                });
                if date_ok && kw_ok {
                    results.push(item);
                    if results.len() >= limit {
                        return Ok(results);
                    }
                }
            }
        }
        Ok(results)
    }

    pub async fn fetch_raw_message(&mut self, folder: &str, uid: &str) -> Result<Vec<u8>> {
        self.examine(folder).await?;
        let cmd = format!("UID FETCH {uid} (BODY.PEEK[])");
        let resp = self.command(&cmd).await?;
        ensure_ok(&resp, &format!("拉取邮件 {uid} 失败"))?;
        resp.literals
            .into_iter()
            .map(|(_, bytes)| bytes)
            .max_by_key(Vec::len)
            .ok_or_else(|| anyhow::anyhow!("未找到邮件 {uid} 的正文内容"))
    }

    pub async fn logout(&mut self) {
        let _ = self.command("LOGOUT").await;
    }

    async fn uid_search_range(
        &mut self,
        after: Option<NaiveDate>,
        before: Option<NaiveDate>,
    ) -> Result<Vec<u64>> {
        let mut criteria = Vec::new();
        if let Some(a) = after {
            criteria.push(format!("SINCE {}", format_imap_date(a)));
        }
        if let Some(b) = before {
            let exclusive_before = b + ChronoDuration::days(1);
            criteria.push(format!("BEFORE {}", format_imap_date(exclusive_before)));
        }
        let search_expr = if criteria.is_empty() {
            "ALL".to_string()
        } else {
            criteria.join(" ")
        };
        let resp = self.command(&format!("UID SEARCH {search_expr}")).await?;
        ensure_ok(&resp, "IMAP 检索邮件失败")?;

        let mut uids = Vec::new();
        for line in &resp.lines {
            if let Some(rest) = line.strip_prefix("* SEARCH") {
                for tok in rest.split_whitespace() {
                    if let Ok(uid) = tok.parse::<u64>() {
                        uids.push(uid);
                    }
                }
            }
        }
        Ok(uids)
    }

    async fn uid_fetch_headers(&mut self, uids: &[u64], folder: &str) -> Result<Vec<MailSummary>> {
        let seq_set = uids
            .iter()
            .map(u64::to_string)
            .collect::<Vec<_>>()
            .join(",");
        let cmd = format!(
            "UID FETCH {seq_set} (UID BODY.PEEK[HEADER.FIELDS (SUBJECT FROM DATE CONTENT-TYPE)])"
        );
        let resp = self.command(&cmd).await?;
        ensure_ok(&resp, "IMAP 拉取邮件头失败")?;

        let mut items = Vec::new();
        for (header_line, raw_headers) in resp.literals {
            let Some(uid) = extract_uid_from_fetch_line(&header_line) else {
                continue;
            };
            items.push(parse_header_summary(
                &raw_headers,
                format!("{folder}/{uid}"),
                folder.to_string(),
                None,
            ));
        }
        items.sort_by(|a, b| b.received_at.cmp(&a.received_at));
        Ok(items)
    }

    async fn command(&mut self, body: &str) -> Result<ImapResponse> {
        self.tag_seq = self.tag_seq.saturating_add(1);
        let tag = format!("A{:04}", self.tag_seq);
        let wire = format!("{tag} {body}\r\n");
        timeout(IO_TIMEOUT, self.reader.get_mut().write_all(wire.as_bytes()))
            .await
            .context("IMAP 发送命令超时")??;
        timeout(IO_TIMEOUT, self.reader.get_mut().flush())
            .await
            .context("IMAP flush 超时")??;

        let tag_prefix = format!("{tag} ");
        let mut lines = Vec::new();
        let mut literals = Vec::new();

        loop {
            let line = self.read_line().await?;
            if line.starts_with(&tag_prefix) {
                return Ok(ImapResponse {
                    lines,
                    literals,
                    status_line: line,
                });
            }
            if let Some(size) = parse_literal_size(&line) {
                let mut buf = vec![0u8; size];
                timeout(IO_TIMEOUT, self.reader.read_exact(&mut buf))
                    .await
                    .context("IMAP 读取 literal 超时")??;
                literals.push((line.clone(), buf));
                // 读完 literal 后的收尾行（通常是 `)`）
                let _ = self.read_line().await?;
            }
            lines.push(line);
        }
    }

    async fn read_line(&mut self) -> Result<String> {
        let mut buf = Vec::new();
        let n = timeout(IO_TIMEOUT, self.reader.read_until(b'\n', &mut buf))
            .await
            .context("IMAP 读取响应超时")??;
        if n == 0 {
            bail!("IMAP 连接已提前关闭");
        }
        Ok(String::from_utf8_lossy(&buf)
            .trim_end_matches(['\r', '\n'])
            .to_string())
    }
}

fn ensure_ok(resp: &ImapResponse, context: &str) -> Result<()> {
    let mut parts = resp.status_line.splitn(3, ' ');
    let _tag = parts.next();
    let status = parts.next().unwrap_or_default();
    let detail = parts.next().unwrap_or_default();
    if status.eq_ignore_ascii_case("OK") {
        Ok(())
    } else {
        bail!("{context}：{status} {detail}")
    }
}

fn quote_imap_string(s: &str) -> String {
    let escaped = s.replace('\\', "\\\\").replace('"', "\\\"");
    format!("\"{escaped}\"")
}

fn format_imap_date(d: NaiveDate) -> String {
    const MONTHS: [&str; 12] = [
        "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    ];
    let mon_idx = usize::try_from(d.month().saturating_sub(1)).unwrap_or(0);
    let mon = MONTHS.get(mon_idx).copied().unwrap_or("Jan");
    format!("{:02}-{mon}-{:04}", d.day(), d.year())
}

fn parse_literal_size(line: &str) -> Option<usize> {
    let trimmed = line.trim_end();
    if !trimmed.ends_with('}') {
        return None;
    }
    let open = trimmed.rfind('{')?;
    trimmed[open + 1..trimmed.len() - 1].parse::<usize>().ok()
}

fn extract_uid_from_fetch_line(line: &str) -> Option<u64> {
    let upper = line.to_ascii_uppercase();
    let idx = upper.find("UID ")?;
    let rest = &line[idx + 4..];
    let digits: String = rest.chars().take_while(char::is_ascii_digit).collect();
    digits.parse::<u64>().ok()
}

/// 将文件夹名编码为 IMAP Modified UTF-7（RFC 3501 §5.1.3），支持中文文件夹如「发票」
pub fn encode_mutf7(input: &str) -> String {
    const B64: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+,";
    let mut out = String::with_capacity(input.len());
    let mut non_ascii: Vec<u16> = Vec::new();

    let flush = |buf: &mut Vec<u16>, dst: &mut String| {
        if buf.is_empty() {
            return;
        }
        dst.push('&');
        let bytes: Vec<u8> = buf.iter().flat_map(|u| u.to_be_bytes()).collect();
        for chunk in bytes.chunks(3) {
            let b0 = u32::from(chunk[0]);
            let b1 = u32::from(chunk.get(1).copied().unwrap_or(0));
            let b2 = u32::from(chunk.get(2).copied().unwrap_or(0));
            let triple = (b0 << 16) | (b1 << 8) | b2;
            dst.push(B64[((triple >> 18) & 0x3f) as usize] as char);
            dst.push(B64[((triple >> 12) & 0x3f) as usize] as char);
            if chunk.len() > 1 {
                dst.push(B64[((triple >> 6) & 0x3f) as usize] as char);
            }
            if chunk.len() > 2 {
                dst.push(B64[(triple & 0x3f) as usize] as char);
            }
        }
        dst.push('-');
        buf.clear();
    };

    for ch in input.chars() {
        let code = ch as u32;
        if (0x20..=0x7e).contains(&code) {
            flush(&mut non_ascii, &mut out);
            if ch == '&' {
                out.push_str("&-");
            } else {
                out.push(ch);
            }
        } else {
            let mut units = [0u16; 2];
            non_ascii.extend_from_slice(ch.encode_utf16(&mut units));
        }
    }
    flush(&mut non_ascii, &mut out);
    out
}
