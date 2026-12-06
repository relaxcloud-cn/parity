use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use chrono::{NaiveDate, Utc};
use invoice_core::db::Ledger;
use invoice_core::dedup::reconcile_invoices;
use invoice_core::fingerprint::compute_business_fingerprint;
use invoice_core::model::{
    AppConfig, DedupMatch, EntertainmentMeta, HistoricalApproval, Invoice, InvoiceCategory,
    InvoiceRole, InvoiceStatus, InvoiceVendorKind, RailTicketMeta, SubstituteMeta,
    TaxiItineraryMeta,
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
            "used_browser_fallback": fetched.used_browser_fallback,
            "needs_manual_download": fetched.needs_manual_download,
            "manual_reason": fetched.manual_reason,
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
    #[serde(default)]
    role: Option<InvoiceRole>,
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
        role: input.role.unwrap_or_default(),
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
        substitute_meta: (input.role == Some(InvoiceRole::Substitute)).then(|| SubstituteMeta {
            ticket_face_cents: Some(input.amount_cents),
            ..SubstituteMeta::default()
        }),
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
            description: "写入或更新发票记录到本地 SQLite 账本，自动计算业务指纹并运行财务 Verifier 校验。\
                重要：即使将票据标记为 skipped_duplicate（已排除重复），也必须填写或保留完整的 invoice_number、issue_date、service_date、file_path、rail_meta/taxi_meta 与具体消费摘要（车次/起终点/日期/行程明细），严禁把 description 写成“重复票据，用户确认跳过”这类空泛文案覆盖原内容。"
                .to_string(),
            parameters_schema: json!({
                "type": "object",
                "required": ["amount_cents", "seller_name", "description"],
                "properties": {
                    "id": { "type": "string" },
                    "role": {
                        "type": "string",
                        "enum": ["normal", "uninvoiced_expense", "substitute"],
                        "description": "票据角色：normal=正常报销发票/海外收据（默认）；uninvoiced_expense=无发票实付支出（待找替票）；substitute=专门用于冲抵无票支出的替票"
                    },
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
                    },
                    "allow_duplicate": {
                        "type": "boolean",
                        "description": "仅在用户通过 duplicate_alert 卡片明确确认仍要报销时设为 true"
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
        let has_explicit_id = args
            .get("id")
            .and_then(Value::as_str)
            .is_some_and(|s| Uuid::parse_str(s).is_ok());
        let allow_duplicate = args
            .get("allow_duplicate")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        let net_cents = args.get("net_amount_cents").and_then(Value::as_i64);
        let mut inv = build_invoice_from_args(args)?;
        if inv.batch_id.is_none() {
            inv.batch_id = ctx.batch_id().map(ToString::to_string);
        }

        let guard = self.ledger.lock().map_err(|_| AgentError::ToolExecution {
            tool: "ledger_upsert".to_string(),
            message: "ledger lock poisoned".to_string(),
        })?;

        merge_existing_invoice(&guard, &mut inv, has_explicit_id);

        let duplicate_hit = if !allow_duplicate
            && !matches!(
                inv.status,
                InvoiceStatus::SkippedDuplicate | InvoiceStatus::Submitted
            ) {
            find_historical_duplicate(&guard, &inv)
        } else {
            None
        };

        let issues = verify_invoice(&inv, &self.config.company, net_cents);
        if duplicate_hit.is_some() {
            inv.status = InvoiceStatus::DuplicateSuspected;
        } else if issues.iter().any(|i| i.blocking) && inv.status == InvoiceStatus::Confirmed {
            inv.status = InvoiceStatus::NeedsInput;
        }

        guard
            .upsert_invoice(&inv, Utc::now())
            .map_err(|e| AgentError::ToolExecution {
                tool: "ledger_upsert".to_string(),
                message: e.to_string(),
            })?;

        if allow_duplicate && inv.status == InvoiceStatus::Confirmed {
            let _ = guard.append_event(&invoice_core::db::LedgerEvent {
                id: Uuid::new_v4(),
                entity_id: inv.id.to_string(),
                event_type: "duplicate_override_confirmed".to_string(),
                payload_json: json!({ "source": "ledger_upsert" }).to_string(),
                created_at: Utc::now(),
            });
        }

        let required_action = if duplicate_hit.is_some() {
            Some(
                "该票据命中全局已报销防重底库！必须立即调用 show_card 发射 duplicate_alert 卡片交由用户确认，严禁直接报销或静默跳过。",
            )
        } else if inv.role == InvoiceRole::UninvoicedExpense {
            Some(
                "已登记为无票待替票支出（不计入对外贴票单汇总）。请引导用户上传或指定替票（role=substitute），严禁擅自拿正常报销票冲抵；有了替票后调用 show_card 发射 substitute_match 卡片确认。",
            )
        } else if inv.role == InvoiceRole::Substitute {
            Some(
                "已录入为替票（role=substitute）。若本批次已有待冲抵的无票支出（role=uninvoiced_expense），请立即调用 show_card 发射 substitute_match 卡片由用户确认报销金额口径（默认按实付，可选按票面）与原消费事由。",
            )
        } else if inv.category == InvoiceCategory::NeedsReview
            || (inv.category == InvoiceCategory::Travel && inv.project_name.is_none())
        {
            Some(
                "若归类或关联项目尚不明确，请优先调用 show_card 发射 classify_confirm 卡片交由用户确认，并在确认后调用 memory_save 沉淀规则。",
            )
        } else {
            None
        };

        Ok(ToolOutcome::Completed(json!({
            "invoice_id": inv.id.to_string(),
            "status": inv.status,
            "business_fingerprint": inv.business_fingerprint,
            "verification_issues": issues,
            "duplicate_match": duplicate_hit,
            "required_action": required_action,
        })))
    }
}

fn is_generic_skip_desc(desc: &str) -> bool {
    let trimmed = desc.trim();
    if trimmed.is_empty() {
        return true;
    }
    let short = trimmed.chars().count() <= 24;
    short
        && (trimmed.contains("跳过")
            || trimmed.contains("已排除")
            || trimmed.contains("重复票据")
            || trimmed.contains("重复报销"))
}

fn merge_existing_invoice(guard: &Ledger, inv: &mut Invoice, has_explicit_id: bool) {
    let same_batch_prev = if has_explicit_id {
        guard.get_invoice(inv.id).ok().flatten()
    } else {
        inv.batch_id.as_deref().and_then(|bid| {
            guard
                .list_invoices_by_batch(bid, None)
                .ok()?
                .into_iter()
                .find(|e| {
                    (inv.invoice_number.is_some() && e.invoice_number == inv.invoice_number)
                        || e.business_fingerprint == inv.business_fingerprint
                })
        })
    };
    let (prev, adopt_id) = match same_batch_prev {
        Some(p) => (p, true),
        None if inv.status == InvoiceStatus::SkippedDuplicate => {
            let Some(hist) = guard.list_invoices(None).ok().and_then(|list| {
                list.into_iter().find(|e| {
                    e.batch_id != inv.batch_id
                        && !is_generic_skip_desc(&e.description)
                        && ((inv.invoice_number.is_some()
                            && e.invoice_number == inv.invoice_number)
                            || (e.seller_name == inv.seller_name
                                && e.amount_cents == inv.amount_cents))
                })
            }) else {
                return;
            };
            (hist, false)
        }
        None => return,
    };

    if adopt_id {
        inv.id = prev.id;
        inv.batch_id = inv.batch_id.take().or(prev.batch_id);
        inv.approval_instance_id = inv
            .approval_instance_id
            .take()
            .or(prev.approval_instance_id);
    }
    if (inv.source_ref.trim().is_empty() || inv.source_ref == "agent_upsert")
        && !prev.source_ref.trim().is_empty()
    {
        inv.source_ref = prev.source_ref;
    }
    if inv.vendor_kind == InvoiceVendorKind::GenericVat {
        inv.vendor_kind = prev.vendor_kind;
    }
    inv.invoice_number = inv.invoice_number.take().or(prev.invoice_number);
    inv.invoice_code = inv.invoice_code.take().or(prev.invoice_code);
    inv.issue_date = inv.issue_date.or(prev.issue_date);
    inv.service_date = inv.service_date.or(prev.service_date);
    inv.tax_cents = inv.tax_cents.or(prev.tax_cents);
    inv.buyer_name = inv.buyer_name.take().or(prev.buyer_name);
    inv.buyer_tax_id = inv.buyer_tax_id.take().or(prev.buyer_tax_id);
    inv.item_name = inv.item_name.take().or(prev.item_name);
    if inv.category == InvoiceCategory::NeedsReview {
        inv.category = prev.category;
    }
    inv.project_name = inv.project_name.take().or(prev.project_name);
    if inv.file_path.trim().is_empty() {
        inv.file_path = prev.file_path;
    }
    inv.taxi_meta = inv.taxi_meta.take().or(prev.taxi_meta);
    inv.rail_meta = inv.rail_meta.take().or(prev.rail_meta);
    inv.entertainment_meta = inv.entertainment_meta.take().or(prev.entertainment_meta);
    inv.substitute_meta = inv.substitute_meta.take().or(prev.substitute_meta);
    if !prev.description.trim().is_empty()
        && !is_generic_skip_desc(&prev.description)
        && (inv.description.trim().is_empty()
            || (inv.status == InvoiceStatus::SkippedDuplicate
                && is_generic_skip_desc(&inv.description)))
    {
        inv.description = prev.description;
    }
    inv.business_fingerprint = compute_business_fingerprint(inv);
}

fn find_historical_duplicate(guard: &Ledger, inv: &Invoice) -> Option<DedupMatch> {
    let mut history = guard.list_historical_approvals().unwrap_or_default();
    if let Ok(submitted) = guard.list_invoices(Some(InvoiceStatus::Submitted)) {
        for sub in submitted {
            if inv.batch_id.as_deref() == sub.batch_id.as_deref() && sub.id == inv.id {
                continue;
            }
            let inst_id = sub
                .approval_instance_id
                .clone()
                .unwrap_or_else(|| format!("reimbursed:{}", sub.id));
            if !history.iter().any(|h| h.instance_id == inst_id) {
                history.push(HistoricalApproval {
                    instance_id: inst_id,
                    provider: "reimbursed_ledger".to_string(),
                    title: format!("已报销台账 · {}", sub.seller_name),
                    status: "APPROVED".to_string(),
                    submitted_at: sub.created_at,
                    amount_cents: sub.amount_cents,
                    invoice_number: sub.invoice_number.clone(),
                    business_fingerprint: Some(sub.business_fingerprint.clone()),
                    summary: sub.description.clone(),
                });
            }
        }
    }
    reconcile_invoices(std::slice::from_ref(inv), &history)
        .into_iter()
        .next()
}
