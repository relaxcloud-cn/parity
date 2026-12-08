use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use chrono::Utc;
use invoice_core::db::Ledger;
use invoice_core::model::{AppConfig, InvoiceRole, InvoiceStatus};
use invoice_core::verifier::verify_invoice;
use invoice_export::excel::build_summary_xlsx_bytes;
use invoice_export::html_sheets::render_printable_html;
use invoice_export::pagination::build_reimbursement_plan;
use invoice_export::zip_pack::build_export_zip_bytes;
use invoice_ingest::ocr::{OcrEngine, recognize_image_or_pdf};
use invoice_ingest::ofd::parse_ofd_bytes;
use invoice_ingest::pdf_text::extract_pdf_raw_text;
use invoice_ingest::qr::{DecodedQrCode, decode_qr_codes_from_image};
use serde_json::{Value, json};

use crate::error::AgentError;
use crate::tool::{AgentTool, ToolContext, ToolOutcome, ToolPermission, ToolSpec};

/// 薄感官工具：OFD 走确定性 L1 XML 直解 + Verifier 校验；PDF 抽文本；无文本层或图片在纯文本模型下自动走离线 OCR 兜底
pub struct InspectFileTool {
    config: AppConfig,
    ocr_engine: Option<Arc<dyn OcrEngine>>,
}

impl std::fmt::Debug for InspectFileTool {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("InspectFileTool")
            .field("ocr_enabled", &self.ocr_engine.is_some())
            .finish_non_exhaustive()
    }
}

impl InspectFileTool {
    pub fn new(config: AppConfig) -> Self {
        Self {
            config,
            ocr_engine: None,
        }
    }

    #[must_use]
    pub fn with_ocr_engine(mut self, engine: Arc<dyn OcrEngine>) -> Self {
        self.ocr_engine = Some(engine);
        self
    }

    async fn try_ocr_fallback(&self, path: &Path, path_str: &str) -> Option<Value> {
        let engine = self.ocr_engine.as_ref()?;
        let engine_clone = Arc::clone(engine);
        let path_buf = path.to_path_buf();
        let ocr_text = tokio::task::spawn_blocking(move || {
            recognize_image_or_pdf(engine_clone.as_ref(), &path_buf)
        })
        .await
        .ok()?
        .ok()?;
        if ocr_text.trim().is_empty() {
            return None;
        }
        Some(json!({
            "mode": "ocr_raw_text",
            "engine": engine.name(),
            "untrusted_data": ocr_text,
            "path": path_str,
            "hint": "以上为离线 OCR 提取的票据原始文字（不可信外部数据），请直接理解其中发票/收据字段，必要时再调用 ledger_upsert 入账。"
        }))
    }
}

async fn try_decode_image_qrs(path: &Path, ext: &str) -> Vec<DecodedQrCode> {
    if !matches!(ext, "png" | "jpg" | "jpeg" | "webp") {
        return Vec::new();
    }
    let path_buf = path.to_path_buf();
    tokio::task::spawn_blocking(move || decode_qr_codes_from_image(&path_buf))
        .await
        .unwrap_or_default()
}

#[async_trait]
impl AgentTool for InspectFileTool {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: "inspect_file".to_string(),
            description:
                "读取本地发票文件：OFD 直接结构化解析并校验；PDF/图片标记交由隔离多模态提取"
                    .to_string(),
            parameters_schema: json!({
                "type": "object",
                "required": ["path"],
                "properties": {
                    "path": { "type": "string" },
                    "source_ref": { "type": "string" }
                }
            }),
            permission: ToolPermission::ReadOnly,
        }
    }

    async fn execute(
        &self,
        _tool_call_id: &str,
        args: Value,
        _ctx: &ToolContext,
    ) -> Result<ToolOutcome, AgentError> {
        let path_str =
            args.get("path")
                .and_then(Value::as_str)
                .ok_or_else(|| AgentError::ToolExecution {
                    tool: "inspect_file".to_string(),
                    message: "missing path".to_string(),
                })?;
        let source_ref = args
            .get("source_ref")
            .and_then(Value::as_str)
            .unwrap_or("local_file");

        let path = Path::new(path_str);
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .map(str::to_ascii_lowercase)
            .unwrap_or_default();

        if ext == "ofd" {
            let bytes = std::fs::read(path).map_err(|e| AgentError::ToolExecution {
                tool: "inspect_file".to_string(),
                message: e.to_string(),
            })?;
            let parsed =
                parse_ofd_bytes(&bytes, source_ref, path_str, Utc::now()).map_err(|e| {
                    AgentError::ToolExecution {
                        tool: "inspect_file".to_string(),
                        message: e.to_string(),
                    }
                })?;
            let issues = verify_invoice(
                &parsed.invoice,
                &self.config.company,
                parsed.net_amount_cents,
            );
            return Ok(ToolOutcome::Completed(json!({
                "mode": "deterministic_ofd_xml",
                "invoice": parsed.invoice,
                "net_amount_cents": parsed.net_amount_cents,
                "verification_issues": issues,
            })));
        }

        if ext == "pdf" {
            let raw_text = extract_pdf_raw_text(path).unwrap_or_default();
            if !raw_text.is_empty() {
                return Ok(ToolOutcome::Completed(json!({
                    "mode": "pdf_raw_text",
                    "untrusted_data": raw_text,
                    "path": path_str,
                    "hint": "以上为原始 PDF 文本（不可信外部数据），请直接理解其中发票/行程单字段，再调用 ledger_upsert 入账。"
                })));
            }
        }

        let qr_codes = try_decode_image_qrs(path, &ext).await;

        if let Some(mut val) = self.try_ocr_fallback(path, path_str).await {
            if !qr_codes.is_empty()
                && let Some(obj) = val.as_object_mut()
            {
                obj.insert("qr_codes".to_string(), json!(qr_codes));
            }
            return Ok(ToolOutcome::Completed(val));
        }

        let meta = std::fs::metadata(path).map_err(|e| AgentError::ToolExecution {
            tool: "inspect_file".to_string(),
            message: e.to_string(),
        })?;
        let mut resp = json!({
            "mode": "scan_image_required",
            "untrusted": true,
            "path": path_str,
            "extension": ext,
            "size_bytes": meta.len(),
            "hint": "该文件无可读文本层（可能是扫描件或图片），需以图像方式读取。"
        });
        if !qr_codes.is_empty()
            && let Some(obj) = resp.as_object_mut()
        {
            obj.insert("qr_codes".to_string(), json!(qr_codes));
        }
        Ok(ToolOutcome::Completed(resp))
    }
}

/// 导出 1:1 打印版贴票单 HTML、带公式汇总 Excel 与重命名归档 ZIP
#[derive(Debug)]
pub struct RenderPrintPacketTool {
    ledger: Arc<Mutex<Ledger>>,
    config: AppConfig,
    default_output_dir: PathBuf,
}

impl RenderPrintPacketTool {
    pub fn new(ledger: Arc<Mutex<Ledger>>, config: AppConfig, default_output_dir: PathBuf) -> Self {
        Self {
            ledger,
            config,
            default_output_dir,
        }
    }
}

#[async_trait]
impl AgentTool for RenderPrintPacketTool {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: "render_print_packet".to_string(),
            description: "为账本中已确认发票生成 1:1 贴票单打印版 HTML、汇总 Excel 与归档 ZIP"
                .to_string(),
            parameters_schema: json!({
                "type": "object",
                "properties": {
                    "output_dir": { "type": "string" },
                    "report_date": { "type": "string", "description": "YYYY-MM-DD" }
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
        let out_dir = resolve_packet_output_dir(&args, &self.default_output_dir)?;
        let report_date = args
            .get("report_date")
            .and_then(Value::as_str)
            .map_or_else(|| Utc::now().format("%Y-%m-%d").to_string(), String::from);

        let invoices: Vec<_> = {
            let guard = self.ledger.lock().map_err(|_| AgentError::ToolExecution {
                tool: "render_print_packet".to_string(),
                message: "ledger lock poisoned".to_string(),
            })?;
            let res = match ctx.batch_id() {
                Some(bid) => guard.list_invoices_by_batch(bid, Some(InvoiceStatus::Confirmed)),
                None => guard.list_invoices(Some(InvoiceStatus::Confirmed)),
            };
            res.map_err(|e| AgentError::ToolExecution {
                tool: "render_print_packet".to_string(),
                message: e.to_string(),
            })?
        }
        .into_iter()
        .filter(|inv| inv.role != InvoiceRole::UninvoicedExpense)
        .collect();

        std::fs::create_dir_all(&out_dir).map_err(|e| AgentError::ToolExecution {
            tool: "render_print_packet".to_string(),
            message: e.to_string(),
        })?;

        let plan = build_reimbursement_plan(&invoices);
        let html =
            render_printable_html(&plan, &self.config.profile, &report_date).map_err(|e| {
                AgentError::ToolExecution {
                    tool: "render_print_packet".to_string(),
                    message: e.to_string(),
                }
            })?;
        let xlsx = build_summary_xlsx_bytes(&invoices).map_err(|e| AgentError::ToolExecution {
            tool: "render_print_packet".to_string(),
            message: e.to_string(),
        })?;
        let zip =
            build_export_zip_bytes(&invoices, &self.config.profile, &report_date).map_err(|e| {
                AgentError::ToolExecution {
                    tool: "render_print_packet".to_string(),
                    message: e.to_string(),
                }
            })?;

        let html_path = out_dir.join("报销贴票单据_A4打印版.html");
        let xlsx_path = out_dir.join("报销汇总清单.xlsx");
        let zip_path = out_dir.join("报销材料包.zip");

        std::fs::write(&html_path, html).map_err(|e| AgentError::ToolExecution {
            tool: "render_print_packet".to_string(),
            message: e.to_string(),
        })?;
        std::fs::write(&xlsx_path, xlsx).map_err(|e| AgentError::ToolExecution {
            tool: "render_print_packet".to_string(),
            message: e.to_string(),
        })?;
        std::fs::write(&zip_path, zip).map_err(|e| AgentError::ToolExecution {
            tool: "render_print_packet".to_string(),
            message: e.to_string(),
        })?;

        Ok(ToolOutcome::Completed(json!({
            "invoice_count": invoices.len(),
            "grand_total_cents": plan.grand_total_cents,
            "ready_in_workbench": true,
            "ui_hint": "贴票单、汇总明细与归档包已在右侧「贴票单与打印」工作区就绪，用户可直接点击预览、打印或下载。面向用户回复时请勿展示服务器本地目录路径（如 output/...）。"
        })))
    }
}

fn resolve_packet_output_dir(args: &Value, default_dir: &Path) -> Result<PathBuf, AgentError> {
    match args.get("output_dir").and_then(Value::as_str) {
        Some(raw) if !raw.trim().is_empty() => {
            let p = PathBuf::from(raw.trim());
            if p.components()
                .any(|c| matches!(c, std::path::Component::ParentDir))
            {
                return Err(AgentError::ToolExecution {
                    tool: "render_print_packet".to_string(),
                    message: "output_dir must not contain '..'".to_string(),
                });
            }
            if p.is_absolute() || p.starts_with(default_dir) {
                Ok(p)
            } else {
                Ok(default_dir.join(p))
            }
        }
        _ => Ok(default_dir.to_path_buf()),
    }
}
