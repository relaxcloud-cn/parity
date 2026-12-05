#![allow(clippy::unwrap_used)]

use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};

use chrono::{DateTime, Duration, NaiveDate, Utc};
use invoice_connector_feishu::approval::FeishuApprovalProvider;
use invoice_connector_feishu::auth::{FeishuAuth, FeishuCredentials, OAuthToken};
use invoice_connector_feishu::mail::FeishuMailSource;
use invoice_core::model::{
    ApprovalProvider, Invoice, InvoiceCategory, InvoiceSource, InvoiceStatus, InvoiceVendorKind,
    MailSearchQuery,
};
use serde_json::json;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

fn fixed_ts() -> DateTime<Utc> {
    DateTime::parse_from_rfc3339("2026-11-20T08:00:00Z")
        .unwrap()
        .with_timezone(&Utc)
}

async fn spawn_mock_feishu_server(hit_counter: Arc<AtomicUsize>) -> String {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();

    tokio::spawn(async move {
        loop {
            let Ok((mut stream, _)) = listener.accept().await else {
                break;
            };
            hit_counter.fetch_add(1, Ordering::SeqCst);
            let mut buf = [0_u8; 4096];
            let n = stream.read(&mut buf).await.unwrap_or(0);
            let req = String::from_utf8_lossy(&buf[..n]);
            let first_line = req.lines().next().unwrap_or("");

            let body = if first_line.contains("/authen/v2/oauth/token") {
                json!({
                    "code": 0,
                    "access_token": "fresh_tok_123",
                    "refresh_token": "fresh_ref_456",
                    "expires_in": 7200
                })
                .to_string()
            } else if first_line.contains("/folders") {
                json!({
                    "code": 0,
                    "data": { "items": [{ "id": "fld_inv", "name": "invoices" }] }
                })
                .to_string()
            } else if first_line.contains("/messages/msg_nov") {
                json!({
                    "code": 0,
                    "data": {
                        "message": {
                            "message_id": "msg_nov",
                            "folder_id": "fld_inv",
                            "subject": "您的电子发票已开具",
                            "sender": "noreply@example.com",
                            "internal_date_ms": 1_794_700_800_000_i64,
                            "body_plain_text": "请下载：https://nnfp.jss.com.cn/abc，忽略 https://evil.example.org/x",
                            "attachments": [{ "id": "att_1", "filename": "ticket.ofd" }]
                        }
                    }
                })
                .to_string()
            } else if first_line.contains("/messages") {
                json!({
                    "code": 0,
                    "data": {
                        "items": [
                            {
                                "message_id": "msg_oct",
                                "folder_id": "fld_inv",
                                "subject": "10月旧票",
                                "sender": "rail@example.com",
                                "internal_date_ms": 1_791_590_400_000_i64,
                                "has_attachments": true
                            },
                            {
                                "message_id": "msg_nov",
                                "folder_id": "fld_inv",
                                "subject": "您的电子发票已开具",
                                "sender": "noreply@example.com",
                                "internal_date_ms": 1_794_700_800_000_i64,
                                "has_attachments": true
                            }
                        ]
                    }
                })
                .to_string()
            } else {
                json!({ "code": 0, "data": {} }).to_string()
            };

            let resp = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            );
            let _ = stream.write_all(resp.as_bytes()).await;
        }
    });

    format!("http://{addr}")
}

#[tokio::test]
async fn feishu_auth_auto_refreshes_expired_token_and_searches_mail_by_date_range() {
    let hits = Arc::new(AtomicUsize::new(0));
    let base_url = spawn_mock_feishu_server(Arc::clone(&hits)).await;

    let mut creds = FeishuCredentials::new("demo_app_id", "demo_secret");
    creds.base_url = base_url;

    // 放入一个已过期的初始 token，验证会自动触发 refresh_token 刷新
    let expired = OAuthToken {
        access_token: "old_tok".to_string(),
        refresh_token: "old_ref".to_string(),
        expires_at: fixed_ts() - Duration::hours(1),
    };
    let auth = Arc::new(FeishuAuth::new(creds, Some(expired)));

    let refreshed = auth.valid_access_token(fixed_ts()).await.unwrap();
    assert_eq!(refreshed, "fresh_tok_123");

    let mail = FeishuMailSource::new(auth, vec!["jss.com.cn".to_string()]);
    let summaries = mail
        .search_messages(&MailSearchQuery {
            folder: Some("invoices".to_string()),
            query: Some("发票".to_string()),
            received_after: NaiveDate::from_ymd_opt(2026, 11, 1),
            received_before: NaiveDate::from_ymd_opt(2026, 11, 30),
            limit: 10,
        })
        .await
        .unwrap();

    assert_eq!(summaries.len(), 1);
    assert_eq!(summaries[0].message_id, "msg_nov");

    let detail = mail.read_message("msg_nov").await.unwrap();
    assert_eq!(detail.attachments.len(), 1);
    assert_eq!(
        detail.extracted_links,
        vec!["https://nnfp.jss.com.cn/abc".to_string()]
    );
}

#[tokio::test]
async fn approval_provider_dry_run_never_performs_network_request() {
    let hits = Arc::new(AtomicUsize::new(0));
    let base_url = spawn_mock_feishu_server(Arc::clone(&hits)).await;

    let mut creds = FeishuCredentials::new("demo_app_id", "demo_secret");
    creds.base_url = base_url;
    let auth = Arc::new(FeishuAuth::new(creds, None));
    let provider = FeishuApprovalProvider::new(auth, "APPR_CODE_DEMO", "ou_demo_user");

    let inv = Invoice {
        id: uuid::Uuid::new_v4(),
        source_ref: "local:1".to_string(),
        vendor_kind: InvoiceVendorKind::Didi,
        invoice_number: None,
        invoice_code: None,
        issue_date: None,
        service_date: None,
        amount_cents: 4250,
        tax_cents: None,
        seller_name: "示例出行".to_string(),
        buyer_name: None,
        buyer_tax_id: None,
        item_name: None,
        category: InvoiceCategory::Daily,
        project_name: None,
        status: InvoiceStatus::Confirmed,
        description: "打车".to_string(),
        file_path: "a.pdf".to_string(),
        business_fingerprint: "fp".to_string(),
        rail_meta: None,
        taxi_meta: None,
        entertainment_meta: None,
        approval_instance_id: None,
        created_at: fixed_ts(),
    };

    let res = provider.submit_invoice_approval(&inv, true).await.unwrap();
    assert!(res.starts_with("DRY_RUN:"));
    assert_eq!(
        hits.load(Ordering::SeqCst),
        0,
        "dry_run must NEVER issue any HTTP request"
    );
}
