use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;

use async_trait::async_trait;
use chrono::{DateTime, Utc};
use invoice_core::model::{ApprovalFormSchema, ApprovalProvider, HistoricalApproval, Invoice};
use reqwest::multipart;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

pub use crate::approval_form::{
    ApprovalPreviewField, build_approval_preview_fields, build_auto_form_json,
    merge_historical_schema_options, parse_feishu_form_summary,
};
use crate::approval_submit_normalize::normalize_form_for_feishu_submit;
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
struct UatTaskQueryData {
    #[serde(default)]
    tasks: Vec<UatTaskItem>,
}

#[derive(Debug, Deserialize)]
struct UatTaskItem {
    #[serde(default)]
    definition_code: String,
    #[serde(default)]
    definition_name: String,
    #[serde(default)]
    instance_code: String,
    #[serde(default)]
    status: Value,
    #[serde(default)]
    start_time: Value,
}

fn format_task_status(val: &Value) -> String {
    match val {
        Value::String(s) if !s.is_empty() => s.clone(),
        Value::Number(n) => match n.as_i64() {
            Some(1) => "PENDING".to_string(),
            Some(2) => "APPROVED".to_string(),
            Some(3) => "REJECTED".to_string(),
            Some(4) => "CANCELED".to_string(),
            _ => n.to_string(),
        },
        _ => "UNKNOWN".to_string(),
    }
}

fn parse_ts_value(val: &Value) -> DateTime<Utc> {
    match val {
        Value::String(s) => parse_ms_ts(s),
        Value::Number(n) => n
            .as_i64()
            .and_then(DateTime::from_timestamp_millis)
            .unwrap_or(DateTime::UNIX_EPOCH),
        _ => DateTime::UNIX_EPOCH,
    }
}

#[derive(Debug, Deserialize)]
struct UatInstanceDetailData {
    #[serde(default)]
    approval_name: Option<String>,
    #[serde(default)]
    status: String,
    #[serde(default)]
    start_time: String,
    #[serde(default)]
    form: String,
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

/// 自动发现的企业飞书审批模板摘要
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveredApprovalTemplate {
    pub approval_code: String,
    pub approval_name: String,
    pub recent_count: usize,
}

fn parse_ms_ts(raw: &str) -> DateTime<Utc> {
    raw.trim()
        .parse::<i64>()
        .ok()
        .and_then(DateTime::from_timestamp_millis)
        .unwrap_or(DateTime::UNIX_EPOCH)
}

async fn query_uat_initiated_tasks(auth: &FeishuAuth) -> Result<Vec<UatTaskItem>, FeishuError> {
    let token = auth.valid_access_token(Utc::now()).await?;
    let url = format!(
        "{}/open-apis/approval/v4/tasks/uat_query?topic=3&page_size=50",
        auth.base_url()
    );
    let env: ApiEnvelope<UatTaskQueryData> = auth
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
        });
    }
    Ok(env.data.map(|d| d.tasks).unwrap_or_default())
}

async fn fetch_uat_instance_detail(
    auth: &FeishuAuth,
    instance_code: &str,
) -> Result<Option<UatInstanceDetailData>, FeishuError> {
    let token = auth.valid_access_token(Utc::now()).await?;
    let url = format!(
        "{}/open-apis/approval/v4/instances/uat_get?instance_code={instance_code}",
        auth.base_url()
    );
    let env: ApiEnvelope<UatInstanceDetailData> = auth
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
        });
    }
    Ok(env.data)
}

/// 通过用户身份 (`user_access_token`) 查询「我发起的审批」(`tasks/uat_query?topic=3`) 自动发现公司审批模板
pub async fn discover_approval_templates(
    auth: &FeishuAuth,
    _user_open_id: &str,
) -> Result<Vec<DiscoveredApprovalTemplate>, FeishuError> {
    let tasks = query_uat_initiated_tasks(auth).await?;
    let mut counts: HashMap<String, (String, usize)> = HashMap::new();
    for t in tasks {
        if t.definition_code.is_empty() {
            continue;
        }
        let name = if t.definition_name.is_empty() {
            "未命名审批模板"
        } else {
            t.definition_name.as_str()
        };
        let entry = counts
            .entry(t.definition_code)
            .or_insert_with(|| (name.to_string(), 0));
        entry.1 += 1;
    }

    let mut templates: Vec<DiscoveredApprovalTemplate> = counts
        .into_iter()
        .map(
            |(approval_code, (approval_name, recent_count))| DiscoveredApprovalTemplate {
                approval_code,
                approval_name,
                recent_count,
            },
        )
        .collect();
    templates.sort_by(|a, b| {
        let a_reimb = is_reimbursement_template(&a.approval_name);
        let b_reimb = is_reimbursement_template(&b.approval_name);
        b_reimb
            .cmp(&a_reimb)
            .then_with(|| b.recent_count.cmp(&a.recent_count))
            .then_with(|| a.approval_name.cmp(&b.approval_name))
    });
    Ok(templates)
}

fn is_reimbursement_template(name: &str) -> bool {
    name.contains("报销") || name.contains("费用") || name.contains("差旅") || name.contains("付款")
}

/// 纯 Rust 飞书审批连接器（优先用户身份 `uat_*` 接口，支持模板结构发现、附件上传、批量合单提交与 Dry-Run 保护）
#[derive(Debug)]
pub struct FeishuApprovalProvider {
    auth: Arc<FeishuAuth>,
    approval_code: String,
    user_open_id: String,
}

fn approval_file_upload_url(base_url: &str) -> String {
    let trimmed = base_url.trim_end_matches('/');
    if trimmed == "https://open.feishu.cn" {
        "https://www.feishu.cn/approval/openapi/v2/file/upload".to_string()
    } else if trimmed == "https://open.larksuite.com" {
        "https://www.larksuite.com/approval/openapi/v2/file/upload".to_string()
    } else {
        format!("{trimmed}/approval/openapi/v2/file/upload")
    }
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
        let url = approval_file_upload_url(self.auth.base_url());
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

    async fn upload_invoice_attachments(
        &self,
        token: &str,
        invoices: &[Invoice],
    ) -> Result<Vec<String>, FeishuError> {
        let mut seen = Vec::new();
        let mut codes = Vec::new();
        for inv in invoices {
            let paths = [
                Some(inv.file_path.as_str()),
                inv.taxi_meta
                    .as_ref()
                    .and_then(|t| t.itinerary_pdf_path.as_deref()),
            ];
            for raw in paths.into_iter().flatten() {
                let trimmed = raw.trim();
                if trimmed.is_empty() || seen.iter().any(|p| p == trimmed) {
                    continue;
                }
                let path = Path::new(trimmed);
                if path.is_file() {
                    seen.push(trimmed.to_string());
                    let code = self.upload_attachment(token, path).await?;
                    codes.push(code);
                }
            }
        }
        Ok(codes)
    }
}

#[async_trait]
impl ApprovalProvider for FeishuApprovalProvider {
    fn name(&self) -> &'static str {
        "feishu_approval"
    }

    async fn fetch_approval_schema(&self) -> anyhow::Result<Option<ApprovalFormSchema>> {
        // 1. 优先拉取飞书审批官方模板定义（含真实 radioV2/fieldList 枚举 option）
        if let Ok(token) = self.auth.tenant_access_token().await {
            let url = format!(
                "{}/open-apis/approval/v4/approvals/{}",
                self.auth.base_url(),
                self.approval_code
            );
            if let Ok(resp) = self.auth.http().get(url).bearer_auth(&token).send().await
                && let Ok(env) = resp.json::<ApiEnvelope<ApprovalDefinitionData>>().await
                && env.code == 0
                && let Some(d) = env.data
                && !d.form.trim().is_empty()
            {
                return Ok(Some(ApprovalFormSchema {
                    approval_code: self.approval_code.clone(),
                    approval_name: d.approval_name,
                    form_json: d.form,
                }));
            }
        }

        // 2. 降级：聚合最近最多 10 条历史实例的表单值，自动还原各控件候选选项
        if let Ok(tasks) = query_uat_initiated_tasks(&self.auth).await {
            let matched: Vec<_> = tasks
                .into_iter()
                .filter(|t| t.definition_code == self.approval_code && !t.instance_code.is_empty())
                .take(10)
                .collect();
            let mut forms = Vec::new();
            let mut approval_name = String::new();
            for item in matched {
                if let Ok(Some(detail)) =
                    fetch_uat_instance_detail(&self.auth, &item.instance_code).await
                    && !detail.form.trim().is_empty()
                {
                    if approval_name.is_empty() {
                        approval_name = detail
                            .approval_name
                            .filter(|s| !s.is_empty())
                            .unwrap_or(item.definition_name);
                    }
                    forms.push(detail.form);
                }
            }
            if let Some(merged) = merge_historical_schema_options(&forms) {
                return Ok(Some(ApprovalFormSchema {
                    approval_code: self.approval_code.clone(),
                    approval_name,
                    form_json: merged,
                }));
            }
        }

        Ok(None)
    }

    async fn fetch_historical_approvals(&self) -> anyhow::Result<Vec<HistoricalApproval>> {
        let tasks = query_uat_initiated_tasks(&self.auth).await?;
        let mut results = Vec::new();
        for t in tasks {
            if t.definition_code != self.approval_code || t.instance_code.is_empty() {
                continue;
            }
            let (status, submitted_at, amount_cents, invoice_number, summary) =
                match fetch_uat_instance_detail(&self.auth, &t.instance_code).await {
                    Ok(Some(d)) => {
                        let parsed = parse_feishu_form_summary(&d.form);
                        (
                            if d.status.is_empty() {
                                format_task_status(&t.status)
                            } else {
                                d.status
                            },
                            parse_ms_ts(&d.start_time),
                            parsed.amount_cents,
                            parsed.invoice_number,
                            parsed.summary,
                        )
                    }
                    _ => (
                        format_task_status(&t.status),
                        parse_ts_value(&t.start_time),
                        0,
                        None,
                        String::new(),
                    ),
                };
            results.push(HistoricalApproval {
                instance_id: t.instance_code,
                provider: "feishu".to_string(),
                title: t.definition_name,
                status,
                submitted_at,
                amount_cents,
                invoice_number,
                business_fingerprint: None,
                summary,
            });
        }
        Ok(results)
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

        // 飞书官方 POST /open-apis/approval/v4/instances 与文件上传接口仅支持 tenant_access_token
        let token = self.auth.tenant_access_token().await?;
        let file_codes = self.upload_invoice_attachments(&token, invoices).await?;
        let schema_form = self
            .fetch_approval_schema()
            .await
            .ok()
            .flatten()
            .map(|s| s.form_json);
        let raw_form =
            if let Some(custom) = form_override_json.map(str::trim).filter(|s| !s.is_empty()) {
                custom.to_string()
            } else {
                build_auto_form_json(schema_form.as_deref(), invoices, &file_codes)
            };
        let form = normalize_form_for_feishu_submit(&raw_form, schema_form.as_deref(), &file_codes);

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
