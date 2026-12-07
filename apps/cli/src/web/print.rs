use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::UNIX_EPOCH;

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use invoice_core::model::Invoice;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::web::server::ServerState;
use crate::web::session::format_cents_yuan;

#[derive(Debug, Deserialize)]
pub struct PrintPagesRequest {
    pub ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrintAttachmentPageDto {
    pub id: String,
    pub invoice_id: String,
    pub vendor: String,
    pub service_date: String,
    pub amount_yuan: String,
    pub doc_role: String,
    pub doc_label: String,
    pub page_number: usize,
    pub total_pages: usize,
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub image_url: Option<String>,
    pub original_url: String,
    pub filename: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrintPagesResponse {
    pub pages: Vec<PrintAttachmentPageDto>,
}

fn fnv1a_hex(input: &str) -> String {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in input.as_bytes() {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x0100_0000_01b3);
    }
    format!("{hash:016x}")
}

fn normalize_rel_path(raw: &str) -> String {
    raw.trim().trim_start_matches("./").replace('\\', "/")
}

fn encode_artifact_url(rel_path: &str) -> String {
    format!("/api/artifacts/{}", normalize_rel_path(rel_path))
}

fn is_image_ext(ext: &str) -> bool {
    matches!(ext, "png" | "jpg" | "jpeg" | "webp")
}

fn collect_sorted_pngs(dir: &Path) -> Vec<PathBuf> {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut files: Vec<PathBuf> = entries
        .flatten()
        .map(|e| e.path())
        .filter(|p| {
            p.is_file()
                && p.extension()
                    .and_then(|e| e.to_str())
                    .is_some_and(|e| e.eq_ignore_ascii_case("png"))
        })
        .collect();
    files.sort();
    files
}

/// 检测页面最底端是否存在“与正文隔开大片纯白空带的孤立页码（如滴滴行程单底部的页码 1/1）”，
/// 若命中则返回正文截止百分比（用于先裁掉孤立页码再做四周去白边），避免误裁满页多行行程单。
fn detect_isolated_footer_cutoff_pct(png_path: &Path) -> Option<usize> {
    let output = Command::new("magick")
        .arg(png_path)
        .args([
            "-colorspace",
            "Gray",
            "-threshold",
            "96%",
            "-scale",
            "1x100!",
            "txt:-",
        ])
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&output.stdout);
    let mut non_white: Vec<usize> = Vec::new();
    for (idx, line) in text.lines().skip(1).enumerate() {
        if !line.contains("gray(255)") && !line.contains("white") {
            non_white.push(idx);
        }
    }
    let last = *non_white.last()?;
    if last < 92 {
        return None;
    }
    let mut footer_start = last;
    for &y in non_white.iter().rev().skip(1) {
        if footer_start.saturating_sub(y) <= 2 {
            footer_start = y;
        } else {
            if footer_start.saturating_sub(y) >= 12 && last.saturating_sub(footer_start) <= 4 {
                return Some((y + 2).min(95));
            }
            break;
        }
    }
    None
}

fn trim_png_whitespace(png_path: &Path) {
    let mut cmd = Command::new("magick");
    cmd.arg(png_path);
    if let Some(cut_pct) = detect_isolated_footer_cutoff_pct(png_path) {
        cmd.args([
            "-gravity",
            "North",
            "-crop",
            &format!("100%x{cut_pct}%+0+0"),
            "+repage",
        ]);
    }
    let _ = cmd
        .args([
            "-fuzz",
            "3%",
            "-trim",
            "+repage",
            "-bordercolor",
            "white",
            "-border",
            "24",
        ])
        .arg(png_path)
        .status();
}

fn render_pdf_to_pngs(pdf_path: &Path) -> Vec<PathBuf> {
    let Ok(meta) = std::fs::metadata(pdf_path) else {
        return Vec::new();
    };
    let mtime = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_secs());
    let key = fnv1a_hex(&format!(
        "v3_smart_trim:{}:{}:{}",
        pdf_path.display(),
        meta.len(),
        mtime
    ));
    let cache_dir = PathBuf::from("data/preview_cache").join(key);
    let existing = collect_sorted_pngs(&cache_dir);
    if !existing.is_empty() {
        return existing;
    }

    if std::fs::create_dir_all(&cache_dir).is_err() {
        return Vec::new();
    }
    let prefix = cache_dir.join("page");
    let status = Command::new("pdftoppm")
        .arg("-png")
        .arg("-r")
        .arg("260")
        .arg(pdf_path)
        .arg(&prefix)
        .status();

    match status {
        Ok(s) if s.success() => {
            let pngs = collect_sorted_pngs(&cache_dir);
            for png in &pngs {
                trim_png_whitespace(png);
            }
            pngs
        }
        _ => Vec::new(),
    }
}

struct DocContext<'a> {
    inv: &'a Invoice,
    service_date: String,
    amount_yuan: String,
    doc_role: &'a str,
    doc_label: &'a str,
    filename: String,
}

fn build_pdf_pages(ctx: &DocContext<'_>, pdf_path: &Path) -> Vec<PrintAttachmentPageDto> {
    let pngs = render_pdf_to_pngs(pdf_path);
    let total = pngs.len();
    if total == 0 {
        return Vec::new();
    }
    let pdf_url = encode_artifact_url(&pdf_path.display().to_string());
    pngs.into_iter()
        .enumerate()
        .map(|(idx, png)| PrintAttachmentPageDto {
            id: format!("{}:{}:{}", ctx.inv.id, ctx.doc_role, idx + 1),
            invoice_id: ctx.inv.id.to_string(),
            vendor: ctx.inv.seller_name.clone(),
            service_date: ctx.service_date.clone(),
            amount_yuan: ctx.amount_yuan.clone(),
            doc_role: ctx.doc_role.to_string(),
            doc_label: ctx.doc_label.to_string(),
            page_number: idx + 1,
            total_pages: total,
            kind: "image".to_string(),
            image_url: Some(encode_artifact_url(&png.display().to_string())),
            original_url: pdf_url.clone(),
            filename: ctx.filename.clone(),
        })
        .collect()
}

fn build_doc_pages(
    inv: &Invoice,
    raw_path: &str,
    doc_role: &str,
    doc_label: &str,
) -> Vec<PrintAttachmentPageDto> {
    let rel = normalize_rel_path(raw_path);
    let path = PathBuf::from(&rel);
    if !path.is_file() {
        return Vec::new();
    }
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();
    let ctx = DocContext {
        inv,
        service_date: inv
            .effective_date()
            .map_or_else(|| "-".to_string(), |d| d.to_string()),
        amount_yuan: format_cents_yuan(inv.amount_cents),
        doc_role,
        doc_label,
        filename: path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("attachment")
            .to_string(),
    };
    let original_url = encode_artifact_url(&rel);

    if is_image_ext(&ext) {
        return vec![PrintAttachmentPageDto {
            id: format!("{}:{}:1", inv.id, doc_role),
            invoice_id: inv.id.to_string(),
            vendor: inv.seller_name.clone(),
            service_date: ctx.service_date,
            amount_yuan: ctx.amount_yuan,
            doc_role: doc_role.to_string(),
            doc_label: doc_label.to_string(),
            page_number: 1,
            total_pages: 1,
            kind: "image".to_string(),
            image_url: Some(original_url.clone()),
            original_url,
            filename: ctx.filename,
        }];
    }

    // OFD 文件若同目录存在同名 PDF（如 12306 邮件同时附带 .ofd 与 .pdf），优先用 PDF 渲染原件图
    let render_pdf_path = if ext == "pdf" {
        Some(path)
    } else if ext == "ofd" {
        let sibling_pdf = path.with_extension("pdf");
        sibling_pdf.is_file().then_some(sibling_pdf)
    } else {
        None
    };

    if let Some(pdf_path) = render_pdf_path {
        let pages = build_pdf_pages(&ctx, &pdf_path);
        if !pages.is_empty() {
            return pages;
        }
    }

    vec![PrintAttachmentPageDto {
        id: format!("{}:{}:fallback", inv.id, doc_role),
        invoice_id: inv.id.to_string(),
        vendor: inv.seller_name.clone(),
        service_date: ctx.service_date,
        amount_yuan: ctx.amount_yuan,
        doc_role: doc_role.to_string(),
        doc_label: doc_label.to_string(),
        page_number: 1,
        total_pages: 1,
        kind: "ofd_fallback".to_string(),
        image_url: None,
        original_url,
        filename: ctx.filename,
    }]
}

pub async fn post_invoice_print_pages(
    State(state): State<ServerState>,
    Json(req): Json<PrintPagesRequest>,
) -> Result<Json<PrintPagesResponse>, StatusCode> {
    let invoices: Vec<Invoice> = {
        let guard = state
            .ledger
            .lock()
            .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
        let mut out = Vec::with_capacity(req.ids.len());
        for raw_id in &req.ids {
            if let Ok(uuid) = Uuid::parse_str(raw_id)
                && let Ok(Some(inv)) = guard.get_invoice(uuid)
            {
                out.push(inv);
            }
        }
        out
    };

    let pages = tokio::task::spawn_blocking(move || {
        let mut collected = Vec::new();
        for inv in &invoices {
            collected.extend(build_doc_pages(inv, &inv.file_path, "invoice", "发票原件"));
            if let Some(itin) = inv
                .taxi_meta
                .as_ref()
                .and_then(|t| t.itinerary_pdf_path.as_deref())
                && !itin.trim().is_empty()
            {
                collected.extend(build_doc_pages(inv, itin, "itinerary", "配套行程单"));
            }
            for (idx, extra) in inv.extra_attachments.iter().enumerate() {
                if !extra.trim().is_empty() {
                    let role = format!("extra_{}", idx + 1);
                    collected.extend(build_doc_pages(inv, extra, &role, "付款截图/佐证"));
                }
            }
        }
        collected
    })
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok(Json(PrintPagesResponse { pages }))
}
