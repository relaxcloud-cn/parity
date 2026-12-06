use std::path::Path;
use std::sync::Arc;

use async_trait::async_trait;
use chrono::{DateTime, Utc};
use invoice_core::fingerprint::format_yuan_cents;
use invoice_core::model::{ApprovalFormSchema, ApprovalProvider, HistoricalApproval, Invoice};
use reqwest::multipart;
use serde::Deserialize;
use serde_json::{Value, json};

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

#[derive(Debug, Deserialize)]
struct ApprovalDefinitionData {
    #[serde(default)]
    approval_name: String,
    #[serde(default)]
    form: String,
}

#[derive(Debug, Deserialize)]
struct UploadFileData {
    code: String,
}

/// 纯 Rust 飞书审批连接器（实现 `ApprovalProvider`，支持拉取模板、上传附件、批量合单提交与 Dry-Run 保护）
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

    async fn upload_attachment(&self, token: &str, path: &Path) -> Result<String, FeishuError> {
        let bytes = tokio::fs::read(path)
            .await
            .map_err(|e| FeishuError::InvalidResponse(format!("read attachment failed: {e}")))?;
        let filename = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("invoice.pdf")
            .to_string();
        let part = multipart::Part::bytes(bytes).file_name(filename.clone());
        let form = multipart::Form::new()
            .text("name", filename)
            .text("type", "attachment")
            .part("content", part);
        let url = format!(
            "{}/open-apis/approval/v4/files/upload",
            self.auth.base_url()
        );
        let env: ApiEnvelope<UploadFileData> = self
            .auth
            .http()
            .post(url)
            .bearer_auth(token)
            .multipart(form)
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
        env.data
            .map(|d| d.code)
            .ok_or_else(|| FeishuError::InvalidResponse("missing uploaded file code".to_string()))
    }

    async fn upload_invoice_attachments(&self, token: &str, invoices: &[Invoice]) -> Vec<String> {
        let mut codes = Vec::new();
        for inv in invoices {
            let trimmed = inv.file_path.trim();
            if trimmed.is_empty() {
                continue;
            }
            let path = Path::new(trimmed);
            if path.is_file()
                && let Ok(code) = self.upload_attachment(token, path).await
            {
                codes.push(code);
            }
        }
        codes
    }
}

/// 根据飞书审批模板控件结构自动映射批次票据字段（全整型分汇总，零浮点误差）
pub fn build_auto_form_json(
    schema_form_json: Option<&str>,
    invoices: &[Invoice],
    file_codes: &[String],
) -> String {
    let total_cents: i64 = invoices.iter().map(|i| i.amount_cents).sum();
    let total_yuan = format_yuan_cents(total_cents);
    let today = Utc::now().format("%Y-%m-%d").to_string();
    let summary = format_batch_summary(invoices, &total_yuan);

    if let Some(raw) = schema_form_json
        && let Ok(widgets) = serde_json::from_str::<Vec<Value>>(raw)
    {
        let mut filled = Vec::new();
        for w in widgets {
            let id = w.get("id").and_then(Value::as_str).unwrap_or_default();
            let wtype = w.get("type").and_then(Value::as_str).unwrap_or_default();
            if id.is_empty() || wtype.is_empty() {
                continue;
            }
            let value = match wtype {
                "amount" | "number" => json!(total_yuan),
                "textarea" => json!(summary),
                "input" => json!(format!(
                    "报销申请（共 {} 笔，合计 ¥{total_yuan}）",
                    invoices.len()
                )),
                "date" => json!(today),
                "attachmentV2" if !file_codes.is_empty() => json!(file_codes),
                _ => continue,
            };
            filled.push(json!({ "id": id, "type": wtype, "value": value }));
        }
        if !filled.is_empty() {
            return serde_json::to_string(&filled).unwrap_or_else(|_| "[]".to_string());
        }
    }

    serde_json::to_string(&json!([{
        "name": "报销明细",
        "type": "textarea",
        "value": summary,
    }]))
    .unwrap_or_else(|_| "[]".to_string())
}

fn format_batch_summary(invoices: &[Invoice], total_yuan: &str) -> String {
    let mut lines = Vec::with_capacity(invoices.len() + 1);
    for (idx, inv) in invoices.iter().enumerate() {
        let date = inv
            .effective_date()
            .map_or_else(|| "-".to_string(), |d| d.to_string());
        let proj = inv
            .project_name
            .as_deref()
            .map_or_else(String::new, |p| format!(" [{p}]"));
        let num = inv
            .invoice_number
            .as_deref()
            .map_or_else(String::new, |n| format!(" 票号:{n}"));
        lines.push(format!(
            "{}. [{}]{proj} {date} {} · {} · ¥{}{num}",
            idx + 1,
            inv.category.display_zh(),
            inv.seller_name,
            inv.description,
            format_yuan_cents(inv.amount_cents),
        ));
    }
    lines.push(format!("合计：{} 笔，¥{total_yuan} 元", invoices.len()));
    lines.join("\n")
}

#[async_trait]
impl ApprovalProvider for FeishuApprovalProvider {
    fn name(&self) -> &'static str {
        "feishu_approval"
    }

    async fn fetch_approval_schema(&self) -> anyhow::Result<Option<ApprovalFormSchema>> {
        let token = self.auth.valid_access_token(Utc::now()).await?;
        let url = format!(
            "{}/open-apis/approval/v4/approvals/{}",
            self.auth.base_url(),
            self.approval_code
        );
        let env: ApiEnvelope<ApprovalDefinitionData> = self
            .auth
            .http()
            .get(url)
            .bearer_auth(&token)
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
        Ok(env.data.map(|d| ApprovalFormSchema {
            approval_code: self.approval_code.clone(),
            approval_name: d.approval_name,
            form_json: d.form,
        }))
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
        self.submit_batch_approval(std::slice::from_ref(invoice), None, false)
            .await
    }

    async fn submit_batch_approval(
        &self,
        invoices: &[Invoice],
        form_override_json: Option<&str>,
        dry_run: bool,
    ) -> anyhow::Result<String> {
        if invoices.is_empty() {
            anyhow::bail!("no invoices provided for approval submission");
        }
        if dry_run {
            return Ok(format!("DRY_RUN:batch:{}", invoices.len()));
        }

        let token = self.auth.valid_access_token(Utc::now()).await?;
        let file_codes = self.upload_invoice_attachments(&token, invoices).await;
        let form = if let Some(custom) = form_override_json.map(str::trim).filter(|s| !s.is_empty())
        {
            custom.to_string()
        } else {
            let schema_form = self
                .fetch_approval_schema()
                .await
                .ok()
                .flatten()
                .map(|s| s.form_json);
            build_auto_form_json(schema_form.as_deref(), invoices, &file_codes)
        };

        let url = format!("{}/open-apis/approval/v4/instances", self.auth.base_url());
        let env: ApiEnvelope<CreateInstanceData> = self
            .auth
            .http()
            .post(url)
            .bearer_auth(&token)
            .json(&json!({
                "approval_code": self.approval_code,
                "open_id": self.user_open_id,
                "form": form,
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
