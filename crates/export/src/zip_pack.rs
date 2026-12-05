use std::io::{Cursor, Write};
use std::path::Path;

use invoice_core::fingerprint::format_yuan_cents;
use invoice_core::model::{Invoice, UserProfile};
use zip::ZipWriter;
use zip::write::SimpleFileOptions;

use crate::error::ExportError;
use crate::excel::build_summary_xlsx_bytes;
use crate::html_sheets::render_printable_html;
use crate::pagination::build_reimbursement_plan;

/// 生成规范重命名后的归档附件文件名（如 `01_差旅报销_20261118_112.00元.ofd`）
pub fn canonical_attachment_name(index: usize, inv: &Invoice) -> String {
    let date = inv
        .effective_date()
        .map_or_else(|| "unknown".to_string(), |d| d.format("%Y%m%d").to_string());
    let ext = Path::new(&inv.file_path)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("pdf");
    format!(
        "{:02}_{}_{}_{}元.{ext}",
        index + 1,
        inv.category.display_zh(),
        date,
        format_yuan_cents(inv.amount_cents)
    )
}

/// 将汇总 Excel、1:1 打印版贴票单 HTML 以及本地存在的原票附件打包成 ZIP 字节流
pub fn build_export_zip_bytes(
    invoices: &[Invoice],
    profile: &UserProfile,
    report_date: &str,
) -> Result<Vec<u8>, ExportError> {
    if invoices.is_empty() {
        return Err(ExportError::EmptyBatch);
    }

    let plan = build_reimbursement_plan(invoices);
    let xlsx_bytes = build_summary_xlsx_bytes(invoices)?;
    let html_sheets = render_printable_html(&plan, profile, report_date)?;

    let mut cursor = Cursor::new(Vec::new());
    {
        let mut zip = ZipWriter::new(&mut cursor);
        let opts = SimpleFileOptions::default();

        zip.start_file("报销汇总清单.xlsx", opts)?;
        zip.write_all(&xlsx_bytes)?;

        zip.start_file("报销贴票单据_A4打印版.html", opts)?;
        zip.write_all(html_sheets.as_bytes())?;

        for (idx, inv) in invoices.iter().enumerate() {
            let src = Path::new(&inv.file_path);
            if src.is_file() {
                let bytes = std::fs::read(src)?;
                let archive_name = format!("invoices/{}", canonical_attachment_name(idx, inv));
                zip.start_file(archive_name, opts)?;
                zip.write_all(&bytes)?;
            }
            if let Some(itin_path) = inv
                .taxi_meta
                .as_ref()
                .and_then(|t| t.itinerary_pdf_path.as_deref())
                && Path::new(itin_path).is_file()
            {
                let bytes = std::fs::read(itin_path)?;
                let base = canonical_attachment_name(idx, inv);
                let stem = base.rsplit_once('.').map_or(base.as_str(), |(s, _)| s);
                let itin_ext = Path::new(itin_path)
                    .extension()
                    .and_then(|e| e.to_str())
                    .unwrap_or("pdf");
                zip.start_file(format!("invoices/{stem}_行程单.{itin_ext}"), opts)?;
                zip.write_all(&bytes)?;
            }
        }

        zip.finish()?;
    }

    Ok(cursor.into_inner())
}
