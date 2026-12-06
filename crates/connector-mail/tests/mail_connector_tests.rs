#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

use chrono::NaiveDate;
use invoice_connector_mail::imap::{ImapClient, encode_mutf7};
use invoice_connector_mail::mime::parse_full_message;
use invoice_connector_mail::pop3::Pop3Client;
use invoice_core::model::MailSearchQuery;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader, DuplexStream, duplex};

fn sample_rfc822_invoice() -> Vec<u8> {
    concat!(
        "From: 12306 <ticket@example.com>\r\n",
        "Subject: =?UTF-8?B?6ZOB6Lev55S15a2Q5a6i56Wo?=\r\n",
        "Date: Thu, 05 Nov 2026 09:30:00 +0800\r\n",
        "MIME-Version: 1.0\r\n",
        "Content-Type: multipart/mixed; boundary=\"BOUND42\"\r\n\r\n",
        "--BOUND42\r\n",
        "Content-Type: text/plain; charset=utf-8\r\n\r\n",
        "您的电子发票已开具，下载链接：https://nnfp.jss.com.cn/abc123\r\n",
        "忽略非白名单链接：https://evil.example.org/phish.pdf\r\n",
        "--BOUND42\r\n",
        "Content-Type: application/pdf; name=\"ticket_20261105.pdf\"\r\n",
        "Content-Disposition: attachment; filename=\"ticket_20261105.pdf\"\r\n",
        "Content-Transfer-Encoding: base64\r\n\r\n",
        "JVBERi0xLjQKJSBkdW1teSBwZGYK\r\n",
        "--BOUND42--\r\n",
    )
    .as_bytes()
    .to_vec()
}

fn spawn_fake_imap_server(
    server_io: DuplexStream,
    raw_mail: Vec<u8>,
) -> tokio::task::JoinHandle<()> {
    tokio::spawn(async move {
        let mut reader = BufReader::new(server_io);
        reader
            .get_mut()
            .write_all(b"* OK fake imap ready\r\n")
            .await
            .unwrap();
        let headers = concat!(
            "From: 12306 <ticket@example.com>\r\n",
            "Subject: 12306 invoice\r\n",
            "Date: Thu, 05 Nov 2026 09:30:00 +0800\r\n",
            "Content-Type: multipart/mixed; boundary=\"B\"\r\n\r\n",
        );
        let mut line = String::new();
        while reader.read_line(&mut line).await.unwrap() > 0 {
            let trimmed = line.trim();
            let tag = trimmed.split_whitespace().next().unwrap_or("A");
            if trimmed.contains(" LOGIN ")
                || trimmed.contains(" ID ")
                || trimmed.contains(" EXAMINE ")
            {
                let resp = format!("{tag} OK done\r\n");
                reader.get_mut().write_all(resp.as_bytes()).await.unwrap();
            } else if trimmed.contains(" UID SEARCH ") {
                assert!(
                    trimmed.contains("SINCE 01-Nov-2026") && trimmed.contains("BEFORE 01-Dec-2026")
                );
                let resp = format!("* SEARCH 101\r\n{tag} OK search complete\r\n");
                reader.get_mut().write_all(resp.as_bytes()).await.unwrap();
            } else if trimmed.contains("HEADER.FIELDS") {
                let resp = format!(
                    "* 1 FETCH (UID 101 BODY[HEADER.FIELDS (SUBJECT FROM DATE CONTENT-TYPE)] {{{}}}\r\n{headers})\r\n{tag} OK fetch complete\r\n",
                    headers.len()
                );
                reader.get_mut().write_all(resp.as_bytes()).await.unwrap();
            } else if trimmed.contains("BODY.PEEK[]") {
                let prefix = format!("* 1 FETCH (UID 101 BODY[] {{{}}}\r\n", raw_mail.len());
                reader.get_mut().write_all(prefix.as_bytes()).await.unwrap();
                reader.get_mut().write_all(&raw_mail).await.unwrap();
                let suffix = format!(")\r\n{tag} OK fetch raw complete\r\n");
                reader.get_mut().write_all(suffix.as_bytes()).await.unwrap();
            } else if trimmed.contains(" LOGOUT") {
                let resp = format!("* BYE\r\n{tag} OK logout\r\n");
                reader.get_mut().write_all(resp.as_bytes()).await.unwrap();
                break;
            }
            line.clear();
        }
    })
}

fn spawn_fake_pop3_server(
    server_io: DuplexStream,
    raw_mail: Vec<u8>,
) -> tokio::task::JoinHandle<()> {
    tokio::spawn(async move {
        let mut reader = BufReader::new(server_io);
        reader
            .get_mut()
            .write_all(b"+OK fake pop3 ready\r\n")
            .await
            .unwrap();
        let mut line = String::new();
        while reader.read_line(&mut line).await.unwrap() > 0 {
            let cmd = line.trim();
            if cmd.starts_with("USER ") || cmd.starts_with("PASS ") {
                reader.get_mut().write_all(b"+OK\r\n").await.unwrap();
            } else if cmd == "UIDL" {
                let body =
                    "+OK\r\n1 u1\r\n2 u2\r\n3 u3\r\n4 u4\r\n5 u5\r\n6 u6\r\n7 uid-nov\r\n.\r\n";
                reader.get_mut().write_all(body.as_bytes()).await.unwrap();
            } else if let Some(rest) = cmd.strip_prefix("TOP ") {
                let seq: usize = rest
                    .split_whitespace()
                    .next()
                    .unwrap_or("0")
                    .parse()
                    .unwrap_or(0);
                assert_ne!(seq, 1, "POP3 should have early-stopped before seq 1");
                let hdr = if seq == 7 {
                    "+OK\r\nFrom: didi@example.com\r\nSubject: 滴滴发票\r\nDate: Thu, 05 Nov 2026 10:00:00 +0800\r\nContent-Type: multipart/mixed; boundary=\"x\"\r\n\r\n.\r\n"
                } else {
                    "+OK\r\nFrom: old@example.com\r\nSubject: Old Mail\r\nDate: Tue, 01 Sep 2026 10:00:00 +0800\r\n\r\n.\r\n"
                };
                reader.get_mut().write_all(hdr.as_bytes()).await.unwrap();
            } else if cmd == "RETR 7" {
                reader.get_mut().write_all(b"+OK\r\n").await.unwrap();
                reader.get_mut().write_all(&raw_mail).await.unwrap();
                reader.get_mut().write_all(b"\r\n.\r\n").await.unwrap();
            } else if cmd == "QUIT" {
                reader.get_mut().write_all(b"+OK bye\r\n").await.unwrap();
                break;
            }
            line.clear();
        }
    })
}

#[test]
fn mutf7_encodes_ascii_and_chinese_folder_names() {
    assert_eq!(encode_mutf7("INBOX"), "INBOX");
    assert_eq!(encode_mutf7("A&B"), "A&-B");
    let encoded = encode_mutf7("发票");
    assert!(encoded.starts_with('&') && encoded.ends_with('-') && encoded.is_ascii());
}

#[tokio::test]
async fn imap_client_searches_by_date_range_and_fetches_raw_invoice() {
    let (client_io, server_io) = duplex(16 * 1024);
    let server = spawn_fake_imap_server(server_io, sample_rfc822_invoice());

    let mut client = ImapClient::connect_stream(client_io).await.unwrap();
    client.login("demo@example.com", "auth-code").await.unwrap();
    let query = MailSearchQuery {
        folder: Some("INBOX".to_string()),
        query: Some("12306".to_string()),
        received_after: NaiveDate::from_ymd_opt(2026, 11, 1),
        received_before: NaiveDate::from_ymd_opt(2026, 11, 30),
        limit: 10,
    };
    let summaries = client.search_summaries("INBOX", &query).await.unwrap();
    assert_eq!(summaries.len(), 1);
    assert_eq!(summaries[0].message_id, "INBOX/101");
    assert!(summaries[0].has_attachments);

    let fetched = client.fetch_raw_message("INBOX", "101").await.unwrap();
    client.logout().await;
    server.await.unwrap();

    let tmp_dir = std::env::temp_dir().join("invoice_mail_test_imap");
    let _ = std::fs::remove_dir_all(&tmp_dir);
    let detail = parse_full_message(
        &fetched,
        "INBOX/101".to_string(),
        "INBOX".to_string(),
        "imap_demo",
        &["nnfp.jss.com.cn".to_string()],
        Some(&tmp_dir),
    )
    .unwrap();
    assert_eq!(detail.summary.subject, "铁路电子客票");
    assert_eq!(detail.attachments.len(), 1);
    assert_eq!(detail.attachments[0].filename, "ticket_20261105.pdf");
    assert!(std::path::Path::new(&detail.attachments[0].local_path).exists());
    assert_eq!(
        detail.extracted_links,
        vec!["https://nnfp.jss.com.cn/abc123".to_string()]
    );
    let _ = std::fs::remove_dir_all(&tmp_dir);
}

#[tokio::test]
async fn pop3_client_early_stops_on_old_messages_and_retrieves_by_uidl() {
    let (client_io, server_io) = duplex(16 * 1024);
    let server = spawn_fake_pop3_server(server_io, sample_rfc822_invoice());

    let mut client = Pop3Client::connect_stream(client_io).await.unwrap();
    client.login("demo@example.com", "secret").await.unwrap();
    let query = MailSearchQuery {
        folder: None,
        query: None,
        received_after: NaiveDate::from_ymd_opt(2026, 11, 1),
        received_before: NaiveDate::from_ymd_opt(2026, 11, 30),
        limit: 10,
    };
    let summaries = client.search_summaries(&query).await.unwrap();
    assert_eq!(summaries.len(), 1);
    assert_eq!(summaries[0].message_id, "uid-nov");

    let raw = client.fetch_raw_by_uidl("uid-nov").await.unwrap();
    client.quit().await;
    server.await.unwrap();

    let detail = parse_full_message(
        &raw,
        "uid-nov".to_string(),
        "INBOX".to_string(),
        "pop3_demo",
        &["nnfp.jss.com.cn".to_string()],
        None,
    )
    .unwrap();
    assert_eq!(detail.attachments.len(), 1);
}
