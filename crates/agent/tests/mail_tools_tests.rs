#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use chrono::{NaiveDate, TimeZone, Utc};
use invoice_agent::tool::{AgentTool, ToolContext, ToolOutcome};
use invoice_agent::tools::mail_tools::{MailListAccountsTool, MailReadTool, MailSearchTool};
use invoice_core::model::{InvoiceSource, MailDetail, MailSearchQuery, MailSummary};
use serde_json::json;

#[derive(Debug)]
struct FakeSource {
    id: &'static str,
    label: &'static str,
    provider: &'static str,
    supports_folders: bool,
    fail_with: Option<&'static str>,
    last_query: Mutex<Option<MailSearchQuery>>,
    last_read_id: Mutex<Option<String>>,
}

impl FakeSource {
    fn new(id: &'static str, label: &'static str, provider: &'static str, folders: bool) -> Self {
        Self {
            id,
            label,
            provider,
            supports_folders: folders,
            fail_with: None,
            last_query: Mutex::new(None),
            last_read_id: Mutex::new(None),
        }
    }

    fn failing(mut self, msg: &'static str) -> Self {
        self.fail_with = Some(msg);
        self
    }
}

#[async_trait]
impl InvoiceSource for FakeSource {
    fn name(&self) -> &'static str {
        self.provider
    }
    fn account_id(&self) -> String {
        self.id.to_string()
    }
    fn label(&self) -> String {
        self.label.to_string()
    }
    fn provider(&self) -> &'static str {
        self.provider
    }
    fn supports_folders(&self) -> bool {
        self.supports_folders
    }

    async fn search_messages(&self, query: &MailSearchQuery) -> anyhow::Result<Vec<MailSummary>> {
        if let Ok(mut g) = self.last_query.lock() {
            *g = Some(query.clone());
        }
        if let Some(err) = self.fail_with {
            return Err(anyhow::anyhow!("{err}"));
        }
        Ok(vec![MailSummary {
            message_id: format!("raw_{}", self.id),
            folder: query.folder.clone().unwrap_or_else(|| "INBOX".to_string()),
            subject: format!("电子发票来自{}", self.label),
            sender: "billing@example.com".to_string(),
            received_at: Utc.with_ymd_and_hms(2026, 11, 5, 10, 0, 0).unwrap(),
            has_attachments: true,
        }])
    }

    async fn read_message(&self, message_id: &str) -> anyhow::Result<MailDetail> {
        if let Ok(mut g) = self.last_read_id.lock() {
            *g = Some(message_id.to_string());
        }
        if let Some(err) = self.fail_with {
            return Err(anyhow::anyhow!("{err}"));
        }
        Ok(MailDetail {
            summary: MailSummary {
                message_id: message_id.to_string(),
                folder: "INBOX".to_string(),
                subject: format!("详情: {message_id}"),
                sender: "billing@example.com".to_string(),
                received_at: Utc.with_ymd_and_hms(2026, 11, 5, 10, 0, 0).unwrap(),
                has_attachments: true,
            },
            untrusted_snippet: Some("snippet".to_string()),
            attachments: vec![],
            extracted_links: vec![],
        })
    }
}

#[tokio::test]
async fn multi_source_search_routes_composite_ids_and_warns_on_pop3_folder() {
    let imap = Arc::new(FakeSource::new("qq_imap", "个人QQ邮箱", "imap", true));
    let pop3 = Arc::new(FakeSource::new("m163_pop3", "网易163", "pop3", false));
    let sources: Vec<Arc<dyn InvoiceSource>> = vec![imap.clone(), pop3.clone()];

    let list_tool = MailListAccountsTool::new(sources.clone());
    let ctx = ToolContext::default();
    let ToolOutcome::Completed(listed) = list_tool.execute("c0", json!({}), &ctx).await.unwrap()
    else {
        panic!("expected Completed");
    };
    assert_eq!(listed["count"], 2);

    let search_tool = MailSearchTool::new_multi(sources.clone());
    let ToolOutcome::Completed(out) = search_tool
        .execute(
            "c1",
            json!({
                "received_after": "2026-11-01",
                "received_before": "2026-12-05",
                "folder": "发票"
            }),
            &ctx,
        )
        .await
        .unwrap()
    else {
        panic!("expected Completed");
    };
    assert_eq!(out["count"], 2);
    assert_eq!(out["warnings"].as_array().unwrap().len(), 1);
    assert_eq!(
        imap.last_query
            .lock()
            .unwrap()
            .as_ref()
            .unwrap()
            .received_after,
        NaiveDate::from_ymd_opt(2026, 11, 1)
    );
    assert!(
        pop3.last_query
            .lock()
            .unwrap()
            .as_ref()
            .unwrap()
            .folder
            .is_none(),
        "POP3 must ignore folder filter"
    );

    let pop3_composite_id = out["messages"][1]["message_id"].as_str().unwrap();
    assert_eq!(pop3_composite_id, "m163_pop3::raw_m163_pop3");

    let read_tool = MailReadTool::new_multi(sources);
    let ToolOutcome::Completed(detail) = read_tool
        .execute("c2", json!({ "message_id": pop3_composite_id }), &ctx)
        .await
        .unwrap()
    else {
        panic!("expected Completed");
    };
    assert_eq!(detail["account_id"], "m163_pop3");
    assert_eq!(
        pop3.last_read_id.lock().unwrap().as_deref(),
        Some("raw_m163_pop3")
    );
}

#[tokio::test]
async fn mail_search_enforces_date_span_and_never_emits_feishu_card_for_imap_auth_error() {
    let broken_imap = Arc::new(
        FakeSource::new("qq_imap", "个人QQ邮箱", "imap", true)
            .failing("401 unauthorized: invalid auth code"),
    );
    let search_tool = MailSearchTool::new_multi(vec![broken_imap]);
    let ctx = ToolContext::default();

    // 超出 180 天跨度必须被拒绝
    let span_err = search_tool
        .execute(
            "c_span",
            json!({
                "received_after": "2026-01-01",
                "received_before": "2026-12-01"
            }),
            &ctx,
        )
        .await
        .unwrap_err();
    assert!(span_err.to_string().contains("180"));

    // 截止日早于起始日必须被拒绝
    let order_err = search_tool
        .execute(
            "c_order",
            json!({
                "received_after": "2026-11-10",
                "received_before": "2026-11-01"
            }),
            &ctx,
        )
        .await
        .unwrap_err();
    assert!(order_err.to_string().contains("must not be earlier"));

    // IMAP 鉴权失败不能误弹飞书扫码卡，应直接返回清晰错误
    let auth_err = search_tool
        .execute(
            "c_auth",
            json!({
                "received_after": "2026-11-01",
                "received_before": "2026-11-30"
            }),
            &ctx,
        )
        .await
        .unwrap_err();
    assert!(auth_err.to_string().contains("个人QQ邮箱"));
}
