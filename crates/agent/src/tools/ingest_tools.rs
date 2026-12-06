use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use chrono::{NaiveDate, Utc};
use invoice_core::db::Ledger;
use invoice_core::fingerprint::compute_business_fingerprint;
use invoice_core::model::{
    AppConfig, EntertainmentMeta, Invoice, InvoiceCategory, InvoiceStatus, InvoiceVendorKind,
    RailTicketMeta, TaxiItineraryMeta,
};
use invoice_core::verifier::verify_invoice;
use invoice_ingest::fetcher::fetch_whitelisted_invoice;
use serde::Deserialize;
use serde_json::{Value, json};
use uuid::Uuid;

use crate::error::AgentError;
use crate::tool::{AgentTool, ToolContext, ToolOutcome, ToolPermission, ToolSpec};

/// 白名单云端短链抓取工具（诺诺/百望等，逐跳防 SSRF）
#[derive(Debug)]
pub struct FetchUrlTool {
    allowed_domains: Vec<String>,
    download_dir: PathBuf,
}

impl FetchUrlTool {
    pub fn new(allowed_domains: Vec<String>, download_dir: PathBuf) -> Self {
        Self {
            allowed_domains,
            download_dir,
        }
    }
}

#[async_trait]
impl AgentTool for FetchUrlTool {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: "fetch_url".to_string(),
            description: "按白名单安全抓取云端发票短链（诺诺/百望等），返回本地落盘路径或着陆页中的白名单链接".to_string(),
            parameters_schema: json!({
                "type": "object",
                "required": ["url"],
                "properties": { "url": { "type": "string" } }
            }),
            permission: ToolPermission::ExternalRead,
        }
    }

    async fn execute(
        &self,
        _tool_call_id: &str,
        args: Value,
        _ctx: &ToolContext,
    ) -> Result<ToolOutcome, AgentError> {
        let url =
            args.get("url")
                .and_then(Value::as_str)
                .ok_or_else(|| AgentError::ToolExecution {
                    tool: "fetch_url".to_string(),
                    message: "missing url".to_string(),
                })?;

        let fetched = fetch_whitelisted_invoice(url, &self.allowed_domains, &self.download_dir)
            .await
            .map_err(|e| AgentError::ToolExecution {
                tool: "fetch_url".to_string(),
                message: e.to_string(),
            })?;

        Ok(ToolOutcome::Completed(json!({
            "final_url": fetched.final_url,
            "content_type": fetched.content_type,
            "saved_path": fetched.saved_path,
            "discovered_links": fetched.discovered_links,
            "untrusted_text_preview": fetched.untrusted_text_preview,
        })))
    }
}

/// 账本写入与确定性校验工具（Agent 理解票据后调用此工具入账，强制过 Rust `Verifier`）
#[derive(Debug)]
pub struct LedgerUpsertTool {
    ledger: Arc<Mutex<Ledger>>,
    config: AppConfig,
}

impl LedgerUpsertTool {
    pub fn new(ledger: Arc<Mutex<Ledger>>, config: AppConfig) -> Self {
        Self { ledger, config }
    }
}

#[derive(Debug, Deserialize)]
struct UpsertInvoiceArgs {
    id: Option<String>,
    source_ref: Option<String>,
    #[serde(default)]
    vendor_kind: Option<InvoiceVendorKind>,
    invoice_number: Option<String>,
    invoice_code: Option<String>,
    issue_date: Option<String>,
    service_date: Option<String>,
    amount_cents: i64,
    tax_cents: Option<i64>,
    #[serde(default)]
    seller_name: String,
    buyer_name: Option<String>,
    buyer_tax_id: Option<String>,
    item_name: Option<String>,
    category: Option<InvoiceCategory>,
    project_name: Option<String>,
    status: Option<InvoiceStatus>,
    #[serde(default)]
    description: String,
    #[serde(default)]
    file_path: String,
    rail_meta: Option<RailTicketMeta>,
    taxi_meta: Option<TaxiItineraryMeta>,
    entertainment_meta: Option<EntertainmentMeta>,
}

fn parse_date_opt(raw: Option<&str>) -> Option<NaiveDate> {
    raw.and_then(|s| NaiveDate::parse_from_str(s.trim(), "%Y-%m-%d").ok())
}

fn build_invoice_from_args(args: Value) -> Result<Invoice, AgentError> {
    let input: UpsertInvoiceArgs =
        serde_json::from_value(args).map_err(|e| AgentError::ToolExecution {
            tool: "ledger_upsert".to_string(),
            message: format!("invalid invoice args: {e}"),
        })?;

    let mut inv = Invoice {
        id: input
            .id
            .as_deref()
            .and_then(|s| Uuid::parse_str(s).ok())
            .unwrap_or_else(Uuid::new_v4),
        batch_id: None,
        source_ref: input
            .source_ref
            .unwrap_or_else(|| "agent_upsert".to_string()),
        vendor_kind: input.vendor_kind.unwrap_or(InvoiceVendorKind::GenericVat),
        invoice_number: input.invoice_number,
        invoice_code: input.invoice_code,
        issue_date: parse_date_opt(input.issue_date.as_deref()),
        service_date: parse_date_opt(input.service_date.as_deref()),
        amount_cents: input.amount_cents,
        tax_cents: input.tax_cents,
        seller_name: input.seller_name,
        buyer_name: input.buyer_name,
        buyer_tax_id: input.buyer_tax_id,
        item_name: input.item_name,
        category: input.category.unwrap_or(InvoiceCategory::NeedsReview),
        project_name: input.project_name,
        status: input.status.unwrap_or(InvoiceStatus::Pending),
        description: input.description,
        file_path: input.file_path,
        business_fingerprint: String::new(),
        rail_meta: input.rail_meta,
        taxi_meta: input.taxi_meta,
        entertainment_meta: input.entertainment_meta,
        approval_instance_id: None,
        created_at: Utc::now(),
    };
    inv.business_fingerprint = compute_business_fingerprint(&inv);
    Ok(inv)
}

#[async_trait]
impl AgentTool for LedgerUpsertTool {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: "ledger_upsert".to_string(),
            description:
                "写入或更新发票记录到本地 SQLite 账本，自动计算业务指纹并运行财务 Verifier 校验"
                    .to_string(),
            parameters_schema: json!({
                "type": "object",
                "required": ["amount_cents", "seller_name", "description"],
                "properties": {
                    "id": { "type": "string" },
                    "source_ref": { "type": "string" },
                    "vendor_kind": {
                        "type": "string",
                        "enum": ["railway12306", "didi", "nuo_nuo", "generic_vat", "foreign_receipt"],
                        "description": "海外报销收据/水单（无国内税号）请使用 foreign_receipt，并在 description 注明原币种及折算人民币金额"
                    },
                    "invoice_number": { "type": "string" },
                    "issue_date": { "type": "string" },
                    "service_date": { "type": "string" },
                    "amount_cents": { "type": "integer" },
                    "net_amount_cents": { "type": "integer" },
                    "tax_cents": { "type": "integer" },
                    "seller_name": { "type": "string" },
                    "buyer_name": { "type": "string" },
                    "buyer_tax_id": { "type": "string" },
                    "category": { "type": "string", "enum": ["daily", "travel", "entertainment", "needs_review"] },
                    "project_name": { "type": "string" },
                    "status": { "type": "string", "enum": ["pending", "needs_input", "confirmed", "skipped_duplicate", "submitted"] },
                    "description": { "type": "string" },
                    "file_path": { "type": "string" },
                    "rail_meta": {
                        "type": "object",
                        "description": "12306 铁路电子客票元数据",
                        "properties": {
                            "ticket_no": { "type": "string" },
                            "train_no": { "type": "string" },
                            "from_station": { "type": "string" },
                            "to_station": { "type": "string" },
                            "travel_date": { "type": "string", "description": "YYYY-MM-DD" },
                            "seat_class": { "type": "string" }
                        },
                        "required": ["train_no", "from_station", "to_station", "travel_date"]
                    },
                    "taxi_meta": {
                        "type": "object",
                        "description": "滴滴/网约车配套行程单元数据（vendor_kind=didi 时必填）",
                        "properties": {
                            "city": { "type": "string" },
                            "start_time": { "type": "string" },
                            "origin": { "type": "string" },
                            "destination": { "type": "string" },
                            "itinerary_pdf_path": { "type": "string" }
                        },
                        "required": ["origin", "destination"]
                    },
                    "entertainment_meta": {
                        "type": "object",
                        "description": "招待费补充信息",
                        "properties": {
                            "client_name": { "type": "string" },
                            "location": { "type": "string" },
                            "reason": { "type": "string" }
                        }
                    }
                }
            }),
            permission: ToolPermission::LocalWrite,
        }
    }

    async fn execute(
        &self,
        _tool_call_id: &str,
        args: Value,
        ctx: &ToolContext,
    ) -> Result<ToolOutcome, AgentError> {
        let net_cents = args.get("net_amount_cents").and_then(Value::as_i64);
        let mut inv = build_invoice_from_args(args)?;
        if inv.batch_id.is_none() {
            inv.batch_id = ctx.batch_id().map(ToString::to_string);
        }
        let issues = verify_invoice(&inv, &self.config.company, net_cents);

        // 若存在阻断性财务问题，禁止直接落为 Confirmed
        if issues.iter().any(|i| i.blocking) && inv.status == InvoiceStatus::Confirmed {
            inv.status = InvoiceStatus::NeedsInput;
        }

        let guard = self.ledger.lock().map_err(|_| AgentError::ToolExecution {
            tool: "ledger_upsert".to_string(),
            message: "ledger lock poisoned".to_string(),
        })?;
        guard
            .upsert_invoice(&inv, Utc::now())
            .map_err(|e| AgentError::ToolExecution {
                tool: "ledger_upsert".to_string(),
                message: e.to_string(),
            })?;

        Ok(ToolOutcome::Completed(json!({
            "invoice_id": inv.id.to_string(),
            "status": inv.status,
            "business_fingerprint": inv.business_fingerprint,
            "verification_issues": issues,
        })))
    }
}
