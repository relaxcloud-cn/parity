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

fn mock_feishu_message_response(first_line: &str) -> Option<String> {
    if first_line.contains("/messages/msg_oct") {
        Some(
            json!({
                "code": 0,
                "data": {
                    "message": {
                        "message_id": "msg_oct",
                        "folder_id": "fld_inv",
                        "subject": "10月旧票",
                        "head_from": { "mail_address": "rail@example.com", "name": "铁路" },
                        "internal_date": "1791590400000",
                        "body_plain_text": "",
                        "attachments": [{ "id": "att_0", "filename": "old.ofd" }]
                    }
                }
            })
            .to_string(),
        )
    } else if first_line.contains("/messages/msg_nov") {
        Some(
            json!({
                "code": 0,
                "data": {
                    "message": {
                        "message_id": "msg_nov",
                        "folder_id": "fld_inv",
                        "subject": "您的电子发票已开具",
                        "head_from": { "mail_address": "noreply@example.com", "name": "发票平台" },
                        "internal_date": "1794700800000",
                        "body_plain_text": "请下载：https://nnfp.jss.com.cn/abc，忽略 https://evil.example.org/x",
                        "attachments": [{ "id": "att_1", "filename": "ticket.ofd" }]
                    }
                }
            })
            .to_string(),
        )
    } else if first_line.contains("/messages/msg_dining_html") {
        Some(
            json!({
                "code": 0,
                "data": {
                    "message": {
                        "message_id": "msg_dining_html",
                        "folder_id": "fld_inv",
                        "subject": "示例餐饮店电子发票通知",
                        "head_from": { "mail_address": "bill@keruyun.com", "name": "餐饮开票" },
                        "internal_date": "1794873600000",
                        "body_plain_text": "",
                        "body_html": "<html><body><p>示例餐饮店 价税合计 ¥268.00</p><a href=\"https://fp.keruyun.com/dl/abc.pdf\">下载发票</a></body></html>",
                        "attachments": []
                    }
                }
            })
            .to_string(),
        )
    } else {
        None
    }
}

fn mock_feishu_response(first_line: &str) -> String {
    if let Some(msg_resp) = mock_feishu_message_response(first_line) {
        return msg_resp;
    }
    if first_line.contains("/authen/v2/oauth/token") {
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
            "data": { "items": [
                { "id": "fld_inv", "name": "invoices" },
                { "id": "fld_dining", "name": "dining" }
            ] }
        })
        .to_string()
    } else if first_line.contains("/messages") {
        if !first_line.contains("folder_id=") && !first_line.contains("label_id=") {
            json!({
                        "code": 4039,
                        "msg": "folder_id and label_id selector is invalid: must pass either folder_id or label_id"
                    })
                    .to_string()
        } else if first_line.contains("page_token=p2") {
            json!({
                "code": 0,
                "data": {
                    "items": ["msg_dining_html"],
                    "has_more": false
                }
            })
            .to_string()
        } else if first_line.contains("folder_id=fld_dining") {
            json!({
                "code": 0,
                "data": {
                    "items": ["msg_nov"],
                    "has_more": true,
                    "page_token": "p2"
                }
            })
            .to_string()
        } else {
            json!({
                "code": 0,
                "data": {
                    "items": ["msg_oct", "msg_nov"],
                    "has_more": false
                }
            })
            .to_string()
        }
    } else {
        json!({ "code": 0, "data": {} }).to_string()
    }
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
            let body = mock_feishu_response(first_line);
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

    // 未指定 folder 时应默认携带 folder_id=INBOX，避免飞书返回 code 4039
    let inbox_summaries = mail
        .search_messages(&MailSearchQuery {
            folder: None,
            query: None,
            received_after: NaiveDate::from_ymd_opt(2026, 11, 1),
            received_before: NaiveDate::from_ymd_opt(2026, 11, 30),
            limit: 10,
        })
        .await
        .unwrap();
    assert_eq!(inbox_summaries.len(), 1);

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
        batch_id: None,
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
        expense_type: None,
        project_name: None,
        status: InvoiceStatus::Confirmed,
        description: "打车".to_string(),
        file_path: "a.pdf".to_string(),
        business_fingerprint: "fp".to_string(),
        rail_meta: None,
        taxi_meta: None,
        entertainment_meta: None,
        role: invoice_core::model::InvoiceRole::Normal,
        substitute_meta: None,
        extra_attachments: Vec::new(),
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

#[test]
fn build_auto_form_json_maps_feishu_widgets_with_exact_cents_and_attachments() {
    let inv = Invoice {
        id: uuid::Uuid::new_v4(),
        batch_id: Some("batch_1".to_string()),
        source_ref: "local:1".to_string(),
        vendor_kind: InvoiceVendorKind::Didi,
        invoice_number: Some("26112000000012345678".to_string()),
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
        expense_type: None,
        project_name: None,
        status: InvoiceStatus::Confirmed,
        description: "通勤打车".to_string(),
        file_path: String::new(),
        business_fingerprint: "fp".to_string(),
        rail_meta: None,
        taxi_meta: None,
        entertainment_meta: None,
        role: invoice_core::model::InvoiceRole::Normal,
        substitute_meta: None,
        extra_attachments: Vec::new(),
        approval_instance_id: None,
        created_at: fixed_ts(),
    };
    let schema = r#"[
        {"id":"widget_amt","name":"报销总额","type":"amount"},
        {"id":"widget_desc","name":"报销明细","type":"textarea"},
        {"id":"widget_file","name":"发票附件","type":"attachmentV2"}
    ]"#;
    let form = invoice_connector_feishu::approval::build_auto_form_json(
        Some(schema),
        &[inv],
        &["FILE_CODE_001".to_string()],
    );
    let parsed: serde_json::Value = serde_json::from_str(&form).unwrap();
    let arr = parsed.as_array().unwrap();
    assert_eq!(arr.len(), 3);
    assert_eq!(arr[0]["id"], "widget_amt");
    assert_eq!(arr[0]["value"], "42.50");
    assert_eq!(arr[2]["id"], "widget_file");
    assert_eq!(arr[2]["value"][0], "FILE_CODE_001");
}

#[test]
fn parse_feishu_form_summary_extracts_formula_cents_summary_and_invoice_no() {
    let raw = r#"[
        {"id":"w1","name":"项目类型","type":"radioV2","value":"研发类"},
        {"id":"w2","name":"报销类型","type":"radioV2","value":"差旅"},
        {"id":"w3","name":"报销事由","type":"textarea","value":"出差高铁票 26119121164000191104"},
        {"id":"w4","name":"费用明细","type":"fieldList","value":[[{"name":"金额","type":"amount","value":133.42}]]},
        {"id":"w5","name":"费用汇总","type":"formula","value":133.42}
    ]"#;
    let parsed = invoice_connector_feishu::approval::parse_feishu_form_summary(raw);
    assert_eq!(parsed.amount_cents, 13_342);
    assert_eq!(
        parsed.invoice_number.as_deref(),
        Some("26119121164000191104")
    );
    assert!(parsed.summary.contains("研发类"));
    assert!(parsed.summary.contains("差旅"));
    assert!(parsed.summary.contains("共 1 笔明细"));
}

#[tokio::test]
async fn feishu_auth_persists_rotated_token_and_serializes_concurrent_refreshes() {
    let hits = Arc::new(AtomicUsize::new(0));
    let base_url = spawn_mock_feishu_server(Arc::clone(&hits)).await;
    let tok_path = std::env::temp_dir().join(format!("feishu_tok_{}.json", uuid::Uuid::new_v4()));

    let mut creds = FeishuCredentials::new("demo_app_id", "demo_secret");
    creds.base_url = base_url;

    let expired = OAuthToken {
        access_token: "old_tok".to_string(),
        refresh_token: "old_ref".to_string(),
        expires_at: fixed_ts() - Duration::hours(1),
    };
    let auth = Arc::new(FeishuAuth::new(creds.clone(), Some(expired)).with_token_path(&tok_path));

    // 4 路并发同时触发过期刷新：refresh_lock 保证只打一次 OAuth 接口，不消耗掉单次 refresh_token
    let (r1, r2, r3, r4) = tokio::join!(
        auth.valid_access_token(fixed_ts()),
        auth.valid_access_token(fixed_ts()),
        auth.valid_access_token(fixed_ts()),
        auth.valid_access_token(fixed_ts()),
    );
    assert_eq!(r1.unwrap(), "fresh_tok_123");
    assert_eq!(r2.unwrap(), "fresh_tok_123");
    assert_eq!(r3.unwrap(), "fresh_tok_123");
    assert_eq!(r4.unwrap(), "fresh_tok_123");
    assert_eq!(
        hits.load(Ordering::SeqCst),
        1,
        "concurrent refresh must only invoke OAuth endpoint once"
    );

    // 模拟进程重启：从磁盘重新加载 token，验证新 access_token 与轮换后的 refresh_token 已落盘
    let disk_raw = std::fs::read_to_string(&tok_path).unwrap();
    let disk_tok: OAuthToken = serde_json::from_str(&disk_raw).unwrap();
    assert_eq!(disk_tok.access_token, "fresh_tok_123");
    assert_eq!(disk_tok.refresh_token, "fresh_ref_456");

    let restarted = FeishuAuth::new(creds, Some(disk_tok)).with_token_path(&tok_path);
    assert_eq!(
        restarted.valid_access_token(fixed_ts()).await.unwrap(),
        "fresh_tok_123"
    );
    assert_eq!(hits.load(Ordering::SeqCst), 1);

    let _ = std::fs::remove_file(&tok_path);
}

#[tokio::test]
async fn feishu_mail_paginates_and_extracts_html_only_dining_invoice() {
    let hits = Arc::new(AtomicUsize::new(0));
    let base_url = spawn_mock_feishu_server(Arc::clone(&hits)).await;

    let mut creds = FeishuCredentials::new("demo_app_id", "demo_secret");
    creds.base_url = base_url;
    let tok = OAuthToken {
        access_token: "fresh_tok_123".to_string(),
        refresh_token: "fresh_ref_456".to_string(),
        expires_at: fixed_ts() + Duration::hours(2),
    };
    let auth = Arc::new(FeishuAuth::new(creds, Some(tok)));
    let mail = FeishuMailSource::new(
        auth,
        invoice_core::model::default_allowed_download_domains(),
    );

    let list = mail
        .search_messages(&MailSearchQuery {
            folder: Some("dining".to_string()),
            query: None,
            received_after: Some(NaiveDate::from_ymd_opt(2026, 11, 1).unwrap()),
            received_before: Some(NaiveDate::from_ymd_opt(2026, 11, 30).unwrap()),
            limit: 50,
        })
        .await
        .unwrap();

    assert!(
        list.iter().any(|m| m.message_id == "msg_dining_html"),
        "second-page dining invoice should be retrieved via page_token"
    );

    let detail = mail.read_message("msg_dining_html").await.unwrap();
    let snippet = detail.untrusted_snippet.unwrap_or_default();
    assert!(snippet.contains("示例餐饮店"));
    assert!(snippet.contains("268.00"));
    assert_eq!(
        detail.extracted_links,
        vec!["https://fp.keruyun.com/dl/abc.pdf".to_string()]
    );
}
