use std::time::Duration;

use anyhow::{Context as _, Result, bail};
use chrono::Duration as ChronoDuration;
use invoice_core::model::{MailSearchQuery, MailSummary};
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncWrite, AsyncWriteExt, BufReader};
use tokio::time::timeout;

use crate::mime::parse_header_summary;

const IO_TIMEOUT: Duration = Duration::from_secs(30);
const MAX_POP3_SCAN: usize = 250;
const EARLY_STOP_STREAK: usize = 5;

/// 纯 Rust 异步 POP3 客户端（支持倒序早停扫描与内存测试流）
#[derive(Debug)]
pub struct Pop3Client<S> {
    reader: BufReader<S>,
}

impl<S: AsyncRead + AsyncWrite + Unpin> Pop3Client<S> {
    pub async fn connect_stream(stream: S) -> Result<Self> {
        let mut client = Self {
            reader: BufReader::new(stream),
        };
        let greeting = client.read_line().await?;
        if !greeting.starts_with("+OK") {
            bail!("POP3 握手失败：{greeting}");
        }
        Ok(client)
    }

    pub async fn login(&mut self, username: &str, password: &str) -> Result<()> {
        self.simple_cmd(&format!("USER {username}"), "POP3 用户名校验失败")
            .await?;
        self.simple_cmd(
            &format!("PASS {password}"),
            "POP3 登录失败（请检查邮箱账号与授权码）",
        )
        .await
    }

    pub async fn uidl_list(&mut self) -> Result<Vec<(usize, String)>> {
        self.send_cmd("UIDL").await?;
        let status = self.read_line().await?;
        if !status.starts_with("+OK") {
            bail!("POP3 UIDL 失败：{status}");
        }
        let raw = self.read_multiline_bytes().await?;
        let text = String::from_utf8_lossy(&raw);
        let mut entries = Vec::new();
        for line in text.lines() {
            let mut parts = line.split_whitespace();
            if let (Some(seq_s), Some(uidl)) = (parts.next(), parts.next())
                && let Ok(seq) = seq_s.parse::<usize>()
            {
                entries.push((seq, uidl.to_string()));
            }
        }
        Ok(entries)
    }

    /// 倒序扫描邮件头，连续命中早于 `received_after - 1天` 时立即早停，避免拉爆大邮箱
    pub async fn search_summaries(&mut self, query: &MailSearchQuery) -> Result<Vec<MailSummary>> {
        let mut entries = self.uidl_list().await?;
        entries.sort_by_key(|(seq, _)| *seq);
        entries.reverse();

        let limit = if query.limit == 0 { 30 } else { query.limit };
        let kw = query
            .query
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_ascii_lowercase);
        let early_stop_cutoff = query
            .received_after
            .map(|after| after - ChronoDuration::days(1));

        let mut results = Vec::new();
        let mut older_streak = 0usize;

        for (seq, uidl) in entries.into_iter().take(MAX_POP3_SCAN) {
            let headers = self.top_headers(seq).await?;
            let summary = parse_header_summary(&headers, uidl, "INBOX".to_string(), None);
            let date = summary.received_at.date_naive();

            if let Some(cutoff) = early_stop_cutoff {
                if date < cutoff {
                    older_streak += 1;
                    if older_streak >= EARLY_STOP_STREAK {
                        break;
                    }
                    continue;
                }
                older_streak = 0;
            }

            let date_ok = query.received_after.is_none_or(|a| date >= a)
                && query.received_before.is_none_or(|b| date <= b);
            let kw_ok = kw.as_ref().is_none_or(|k| {
                summary.subject.to_ascii_lowercase().contains(k)
                    || summary.sender.to_ascii_lowercase().contains(k)
            });
            if date_ok && kw_ok {
                results.push(summary);
                if results.len() >= limit {
                    break;
                }
            }
        }

        Ok(results)
    }

    pub async fn fetch_raw_by_uidl(&mut self, target_uidl: &str) -> Result<Vec<u8>> {
        let entries = self.uidl_list().await?;
        let seq = entries
            .into_iter()
            .find(|(_, uidl)| uidl == target_uidl)
            .map(|(seq, _)| seq)
            .ok_or_else(|| anyhow::anyhow!("POP3 收件箱中未找到邮件 UIDL={target_uidl}"))?;

        self.send_cmd(&format!("RETR {seq}")).await?;
        let status = self.read_line().await?;
        if !status.starts_with("+OK") {
            bail!("POP3 RETR 失败：{status}");
        }
        self.read_multiline_bytes().await
    }

    pub async fn quit(&mut self) {
        let _ = self.simple_cmd("QUIT", "QUIT").await;
    }

    async fn top_headers(&mut self, seq: usize) -> Result<Vec<u8>> {
        self.send_cmd(&format!("TOP {seq} 0")).await?;
        let status = self.read_line().await?;
        if !status.starts_with("+OK") {
            bail!("POP3 TOP {seq} 失败：{status}");
        }
        self.read_multiline_bytes().await
    }

    async fn simple_cmd(&mut self, cmd: &str, err_ctx: &str) -> Result<()> {
        self.send_cmd(cmd).await?;
        let line = self.read_line().await?;
        if line.starts_with("+OK") {
            Ok(())
        } else {
            bail!("{err_ctx}：{line}")
        }
    }

    async fn send_cmd(&mut self, cmd: &str) -> Result<()> {
        let wire = format!("{cmd}\r\n");
        timeout(IO_TIMEOUT, self.reader.get_mut().write_all(wire.as_bytes()))
            .await
            .context("POP3 发送命令超时")??;
        timeout(IO_TIMEOUT, self.reader.get_mut().flush())
            .await
            .context("POP3 flush 超时")??;
        Ok(())
    }

    async fn read_line(&mut self) -> Result<String> {
        let mut buf = Vec::new();
        let n = timeout(IO_TIMEOUT, self.reader.read_until(b'\n', &mut buf))
            .await
            .context("POP3 读取响应超时")??;
        if n == 0 {
            bail!("POP3 连接已提前关闭");
        }
        Ok(String::from_utf8_lossy(&buf)
            .trim_end_matches(['\r', '\n'])
            .to_string())
    }

    async fn read_multiline_bytes(&mut self) -> Result<Vec<u8>> {
        let mut out = Vec::new();
        loop {
            let mut line = Vec::new();
            let n = timeout(IO_TIMEOUT, self.reader.read_until(b'\n', &mut line))
                .await
                .context("POP3 读取多行数据超时")??;
            if n == 0 {
                bail!("POP3 多行响应未正常结束");
            }
            if line == b".\r\n" || line == b".\n" {
                break;
            }
            if line.starts_with(b"..") {
                out.extend_from_slice(&line[1..]);
            } else {
                out.extend_from_slice(&line);
            }
        }
        Ok(out)
    }
}
