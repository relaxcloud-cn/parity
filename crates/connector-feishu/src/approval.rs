use std::sync::Arc;

use async_trait::async_trait;
use chrono::{DateTime, Utc};
use invoice_core::model::{ApprovalProvider, HistoricalApproval, Invoice};
use serde::Deserialize;
use serde_json::json;

use crate::auth::FeishuAuth;
use crate::error::FeishuError;

#[derive(Debug, Deserialize)]
struct ApiEnvelope<T> {
    code: i64,
    #[serde(default)]
    msg: String,
    data: Option<T>,
}

#[derive(Debug, Deserialize)]
struct QueryInstancesData {
    #[serde(default)]
    instance_list: Vec<FeishuInstanceItem>,
}

#[derive(Debug, Deserialize)]
struct FeishuInstanceItem {
    instance_code: String,
    #[serde(default)]
    status: String,
    #[serde(default)]
    title: String,
    #[serde(default)]
    start_time_ms: i64,
    #[serde(default)]
    amount_cents: i64,
    invoice_number: Option<String>,
    business_fingerprint: Option<String>,
    #[serde(default)]
    summary: String,
}

#[derive(Debug, Deserialize)]
struct CreateInstanceData {
    instance_code: String,
}

/// 纯 Rust 飞书审批连接器（实现 `ApprovalProvider`，支持历史审批对账与 Dry-Run 保护）
#[derive(Debug)]
pub struct FeishuApprovalProvider {
    auth: Arc<FeishuAuth>,
    approval_code: String,
    user_open_id: String,
}

impl FeishuApprovalProvider {
    pub fn new(
        auth: Arc<FeishuAuth>,
        approval_code: impl Into<String>,
        user_open_id: impl Into<String>,
    ) -> Self {
        Self {
            auth,
            approval_code: approval_code.into(),
            user_open_id: user_open_id.into(),
        }
    }
}

#[async_trait]
impl ApprovalProvider for FeishuApprovalProvider {
    fn name(&self) -> &'static str {
        "feishu_approval"
    }

    async fn fetch_historical_approvals(&self) -> anyhow::Result<Vec<HistoricalApproval>> {
        let token = self.auth.valid_access_token(Utc::now()).await?;
        let url = format!(
            "{}/open-apis/approval/v4/instances/query",
            self.auth.base_url()
        );
        let env: ApiEnvelope<QueryInstancesData> = self
            .auth
            .http()
            .post(url)
            .bearer_auth(&token)
            .json(&json!({
                "approval_code": self.approval_code,
                "user_id": self.user_open_id,
            }))
            .send()
            .await?
            .json()
            .await?;

        if env.code != 0 {
            return Err(FeishuError::Api {
                code: env.code,
                msg: env.msg,
            }
            .into());
        }

        let items = env
            .data
            .unwrap_or(QueryInstancesData {
                instance_list: Vec::new(),
            })
            .instance_list
            .into_iter()
            .map(|it| HistoricalApproval {
                instance_id: it.instance_code,
                provider: "feishu".to_string(),
                title: it.title,
                status: it.status,
                submitted_at: DateTime::from_timestamp_millis(it.start_time_ms)
                    .unwrap_or(DateTime::UNIX_EPOCH),
                amount_cents: it.amount_cents,
                invoice_number: it.invoice_number,
                business_fingerprint: it.business_fingerprint,
                summary: it.summary,
            })
            .collect();

        Ok(items)
    }

    async fn submit_invoice_approval(
        &self,
        invoice: &Invoice,
        dry_run: bool,
    ) -> anyhow::Result<String> {
        if dry_run {
            return Ok(format!("DRY_RUN:{}", invoice.id));
        }

        let token = self.auth.valid_access_token(Utc::now()).await?;
        let url = format!("{}/open-apis/approval/v4/instances", self.auth.base_url());
        let env: ApiEnvelope<CreateInstanceData> = self
            .auth
            .http()
            .post(url)
            .bearer_auth(&token)
            .json(&json!({
                "approval_code": self.approval_code,
                "open_id": self.user_open_id,
                "form": serde_json::to_string(&json!([{
                    "name": "报销明细",
                    "type": "textarea",
                    "value": format!("{} | {} | {}元", invoice.category.display_zh(), invoice.description, invoice.amount_yuan())
                }]))?,
            }))
            .send()
            .await?
            .json()
            .await?;

        if env.code != 0 {
            return Err(FeishuError::Api {
                code: env.code,
                msg: env.msg,
            }
            .into());
        }

        let code = env
            .data
            .ok_or_else(|| FeishuError::InvalidResponse("missing instance_code".to_string()))?
            .instance_code;
        Ok(code)
    }
}
