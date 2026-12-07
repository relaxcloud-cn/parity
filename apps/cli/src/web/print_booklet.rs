use std::path::{Path, PathBuf};
use std::process::Command;

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use invoice_core::model::Invoice;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::web::pdf_impose::impose_originals_to_a4;
use crate::web::state::ServerState;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BookletSection {
    #[serde(default)]
    pub ids: Vec<String>,
    #[serde(default)]
    pub sheet_html: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrintBookletRequest {
    #[serde(default)]
    pub ids: Vec<String>,
    #[serde(default)]
    pub sheet_html: Option<String>,
    #[serde(default)]
    pub sections: Vec<BookletSection>,
    #[serde(default = "default_true")]
    pub include_originals: bool,
    #[serde(default = "default_true")]
    pub save_paper: bool,
}

const fn default_true() -> bool {
    true
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrintBookletResponse {
    pub pdf_url: String,
    pub original_count: usize,
    pub skipped_count: usize,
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
    let trimmed = raw.trim().replace('\\', "/");
    if let Ok(cwd) = std::env::current_dir() {
        let prefix = format!("{}/", cwd.display());
        if let Some(rel) = trimmed.strip_prefix(&prefix) {
            return rel.to_string();
        }
    }
    trimmed.trim_start_matches("./").to_string()
}

fn is_image_ext(ext: &str) -> bool {
    matches!(ext, "png" | "jpg" | "jpeg" | "webp" | "gif" | "bmp")
}

fn find_chromium_bin() -> Option<&'static str> {
    for candidate in [
        "/usr/bin/chromium",
        "/usr/bin/chromium-browser",
        "/usr/bin/google-chrome",
        "chromium",
        "google-chrome",
    ] {
        if Path::new(candidate).is_file() {
            return Some(candidate);
        }
        if Command::new("which")
            .arg(candidate)
            .output()
            .is_ok_and(|o| o.status.success())
        {
            return Some(candidate);
        }
    }
    None
}

fn render_html_to_pdf(html: &str, html_path: &Path, pdf_path: &Path) -> Result<(), String> {
    let bin = find_chromium_bin().ok_or_else(|| "chromium not found".to_string())?;
    std::fs::write(html_path, html).map_err(|e| format!("write html failed: {e}"))?;
    let abs_html = std::fs::canonicalize(html_path).unwrap_or_else(|_| html_path.to_path_buf());
    let file_url = format!("file://{}", abs_html.display());
    let out_arg = format!("--print-to-pdf={}", pdf_path.display());

    let status = Command::new(bin)
        .args([
            "--headless=new",
            "--disable-gpu",
            "--no-sandbox",
            "--no-pdf-header-footer",
            &out_arg,
            &file_url,
        ])
        .status()
        .map_err(|e| format!("spawn chromium failed: {e}"))?;

    if !status.success() || !pdf_path.is_file() {
        return Err("chromium print-to-pdf failed".to_string());
    }
    Ok(())
}

fn wrap_sheet_html(inner_html: &str) -> String {
    format!(
        r#"<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8" />
<style>
@page {{ size: A4 portrait; margin: 12mm; }}
* {{ box-sizing: border-box; }}
body {{ margin: 0; padding: 2px; background: #fff; color: #000; font-family: "Songti SC", "SimSun", "Noto Serif CJK SC", "PingFang SC", serif; font-size: 12px; line-height: 1.5; }}
h2 {{ margin: 0 0 12px; text-align: center; font-size: 18px; font-weight: 700; letter-spacing: 0.25em; }}
table {{ width: calc(100% - 2px); margin: 0 auto; border-collapse: collapse; table-layout: fixed; border: 1px solid #000; }}
th, td {{ border: 1px solid #000; padding: 6px 8px; vertical-align: middle; word-break: break-word; }}
tr.h-9 td {{ height: 42px; }}
p {{ margin: 8px 0 0; font-size: 10.5px; color: #333; }}
.text-center {{ text-align: center; }}
.text-right {{ text-align: right; }}
.font-semibold {{ font-weight: 600; }}
.font-bold {{ font-weight: 700; }}
</style></head><body>{inner_html}</body></html>"#
    )
}

fn wrap_image_to_pdf(img_path: &Path, cache_dir: &Path, key: &str) -> Result<PathBuf, String> {
    let abs_img = std::fs::canonicalize(img_path).unwrap_or_else(|_| img_path.to_path_buf());
    let html = format!(
        r#"<!doctype html><html><head><meta charset="utf-8" />
<style>@page {{ size: A4 portrait; margin: 8mm; }} body {{ margin: 0; display: flex; justify-content: center; align-items: flex-start; background: #fff; }} img {{ max-width: 100%; max-height: 278mm; width: auto; height: auto; object-fit: contain; }}</style>
</head><body><img src="file://{}" /></body></html>"#,
        abs_img.display()
    );
    let html_path = cache_dir.join(format!("img_{key}.html"));
    let pdf_path = cache_dir.join(format!("img_{key}.pdf"));
    render_html_to_pdf(&html, &html_path, &pdf_path)?;
    Ok(pdf_path)
}

fn resolve_original_pdf(raw_path: &str, cache_dir: &Path, idx: usize) -> Option<PathBuf> {
    let rel = normalize_rel_path(raw_path);
    let path = PathBuf::from(&rel);
    if !path.is_file() {
        return None;
    }
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();

    if ext == "pdf" {
        return Some(path);
    }
    if ext == "ofd" {
        let sibling = path.with_extension("pdf");
        if sibling.is_file() {
            return Some(sibling);
        }
        return None;
    }
    if is_image_ext(&ext) {
        let key = fnv1a_hex(&format!("{rel}:{idx}"));
        return wrap_image_to_pdf(&path, cache_dir, &key).ok();
    }
    None
}

fn merge_pdfs(inputs: &[PathBuf], output: &Path) -> Result<(), String> {
    if inputs.is_empty() {
        return Err("no pdf pages to merge".to_string());
    }
    if inputs.len() == 1 {
        std::fs::copy(&inputs[0], output).map_err(|e| format!("copy pdf failed: {e}"))?;
        return Ok(());
    }

    let ok_unite = Command::new("pdfunite")
        .args(inputs)
        .arg(output)
        .status()
        .is_ok_and(|s| s.success() && output.is_file());
    if ok_unite {
        return Ok(());
    }

    let out_flag = format!("-sOutputFile={}", output.display());
    let ok_gs = Command::new("gs")
        .args(["-dBATCH", "-dNOPAUSE", "-q", "-sDEVICE=pdfwrite", &out_flag])
        .args(inputs)
        .status()
        .is_ok_and(|s| s.success() && output.is_file());
    if ok_gs {
        return Ok(());
    }
    Err("pdfunite and gs both failed to merge pdfs".to_string())
}

fn collect_invoice_paths(inv: &Invoice) -> Vec<String> {
    let mut raw_paths = vec![inv.file_path.clone()];
    if let Some(itin) = inv
        .taxi_meta
        .as_ref()
        .and_then(|t| t.itinerary_pdf_path.as_deref())
        && !itin.trim().is_empty()
    {
        raw_paths.push(itin.to_string());
    }
    for extra in &inv.extra_attachments {
        if !extra.trim().is_empty() {
            raw_paths.push(extra.clone());
        }
    }
    raw_paths
}

struct ResolvedSection {
    sheet_html: Option<String>,
    invoices: Vec<Invoice>,
}

fn build_booklet_sync(
    sections: &[ResolvedSection],
    include_originals: bool,
    save_paper: bool,
) -> Result<PrintBookletResponse, String> {
    let cache_dir = PathBuf::from("data/preview_cache/booklets");
    std::fs::create_dir_all(&cache_dir).map_err(|e| format!("create cache dir failed: {e}"))?;
    let run_id = Uuid::new_v4().simple().to_string();
    let mut pdfs: Vec<PathBuf> = Vec::new();
    let mut original_count = 0_usize;
    let mut skipped_count = 0_usize;

    for (sec_idx, section) in sections.iter().enumerate() {
        if let Some(inner) = section
            .sheet_html
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            let html_path = cache_dir.join(format!("sheet_{run_id}_{sec_idx}.html"));
            let pdf_path = cache_dir.join(format!("sheet_{run_id}_{sec_idx}.pdf"));
            render_html_to_pdf(&wrap_sheet_html(inner), &html_path, &pdf_path)?;
            pdfs.push(pdf_path);
        }

        if include_originals {
            let mut original_pdfs: Vec<PathBuf> = Vec::new();
            for inv in &section.invoices {
                for (idx, raw) in collect_invoice_paths(inv).iter().enumerate() {
                    if let Some(pdf) = resolve_original_pdf(raw, &cache_dir, sec_idx * 100 + idx) {
                        original_pdfs.push(pdf);
                        original_count += 1;
                    } else {
                        skipped_count += 1;
                    }
                }
            }
            let sec_key = format!("{run_id}_s{sec_idx}");
            pdfs.extend(impose_originals_to_a4(
                &original_pdfs,
                &cache_dir,
                &sec_key,
                save_paper,
            ));
        }
    }

    let out_rel = format!("data/preview_cache/booklets/booklet_{run_id}.pdf");
    let out_path = PathBuf::from(&out_rel);
    merge_pdfs(&pdfs, &out_path)?;

    Ok(PrintBookletResponse {
        pdf_url: format!("/api/artifacts/{out_rel}"),
        original_count,
        skipped_count,
    })
}

pub async fn post_invoice_print_booklet_pdf(
    State(state): State<ServerState>,
    Json(req): Json<PrintBookletRequest>,
) -> Result<Json<PrintBookletResponse>, (StatusCode, String)> {
    let raw_sections = if req.sections.is_empty() {
        vec![BookletSection {
            ids: req.ids,
            sheet_html: req.sheet_html,
        }]
    } else {
        req.sections
    };

    let sections: Vec<ResolvedSection> = {
        let guard = state
            .ledger
            .lock()
            .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, "ledger lock".to_string()))?;
        raw_sections
            .into_iter()
            .map(|sec| {
                let mut invoices = Vec::with_capacity(sec.ids.len());
                for raw_id in &sec.ids {
                    if let Ok(uuid) = Uuid::parse_str(raw_id)
                        && let Ok(Some(inv)) = guard.get_invoice(uuid)
                    {
                        invoices.push(inv);
                    }
                }
                ResolvedSection {
                    sheet_html: sec.sheet_html,
                    invoices,
                }
            })
            .collect()
    };

    let include_originals = req.include_originals;
    let save_paper = req.save_paper;
    let res = tokio::task::spawn_blocking(move || {
        build_booklet_sync(&sections, include_originals, save_paper)
    })
    .await
    .map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("join error: {e}"),
        )
    })?
    .map_err(|e| (StatusCode::BAD_GATEWAY, e))?;

    Ok(Json(res))
}
