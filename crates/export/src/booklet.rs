use std::path::{Path, PathBuf};
use std::process::Command;

use invoice_core::model::Invoice;
use uuid::Uuid;

use crate::pdf_impose::{impose_originals_to_a4, merge_pdfs_pure_rust};

#[derive(Debug, Clone)]
pub struct BookletSectionData {
    pub sheet_html: Option<String>,
    pub invoices: Vec<Invoice>,
}

#[derive(Debug, Clone)]
pub struct BookletOutput {
    pub rel_path: String,
    pub abs_path: PathBuf,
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
        let prefix = format!("{}/", cwd.display().to_string().replace('\\', "/"));
        if let Some(rel) = trimmed.strip_prefix(&prefix) {
            return rel.to_string();
        }
    }
    trimmed.trim_start_matches("./").to_string()
}

fn is_image_ext(ext: &str) -> bool {
    matches!(ext, "png" | "jpg" | "jpeg" | "webp" | "gif" | "bmp")
}

/// 跨平台探测无头浏览器（Linux / macOS / Windows），用于将报销单 HTML 和图片收据转为 A4 矢量 PDF。
fn find_headless_browser() -> Option<&'static str> {
    #[cfg(target_os = "macos")]
    let candidates = [
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
        "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
        "chromium",
        "google-chrome",
    ];
    #[cfg(target_os = "windows")]
    let candidates = [
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        "msedge.exe",
        "chrome.exe",
    ];
    #[cfg(all(not(target_os = "macos"), not(target_os = "windows")))]
    let candidates = [
        "/usr/bin/chromium",
        "/usr/bin/chromium-browser",
        "/usr/bin/google-chrome",
        "chromium",
        "google-chrome",
    ];

    for candidate in candidates {
        if Path::new(candidate).is_file() {
            return Some(candidate);
        }
        #[cfg(target_os = "windows")]
        let found = Command::new("where")
            .arg(candidate)
            .output()
            .is_ok_and(|o| o.status.success());
        #[cfg(not(target_os = "windows"))]
        let found = Command::new("which")
            .arg(candidate)
            .output()
            .is_ok_and(|o| o.status.success());
        if found {
            return Some(candidate);
        }
    }
    None
}

fn path_to_file_url(path: &Path) -> String {
    let abs = std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let raw = abs.display().to_string().replace('\\', "/");
    let trimmed = raw.strip_prefix("//?/").unwrap_or(&raw);
    if trimmed.starts_with('/') {
        format!("file://{trimmed}")
    } else {
        format!("file:///{trimmed}")
    }
}

fn render_html_to_pdf(html: &str, html_path: &Path, pdf_path: &Path) -> Result<(), String> {
    let bin = find_headless_browser().ok_or_else(|| "headless browser not found".to_string())?;
    std::fs::write(html_path, html).map_err(|e| format!("write html failed: {e}"))?;
    let file_url = path_to_file_url(html_path);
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
        .map_err(|e| format!("spawn browser failed: {e}"))?;

    if !status.success() || !pdf_path.is_file() {
        return Err("browser print-to-pdf failed".to_string());
    }
    Ok(())
}

fn wrap_sheet_html(inner_html: &str) -> String {
    format!(
        r#"<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8" />
<style>
@page {{ size: A4 portrait; margin: 10mm; }}
* {{ box-sizing: border-box; }}
body {{ margin: 0; padding: 2px; background: #fff; color: #000; font-family: "Songti SC", "SimSun", "Noto Serif CJK SC", "PingFang SC", serif; font-size: 12px; line-height: 1.45; }}
h2 {{ margin: 0 0 8px; text-align: center; font-size: 17px; font-weight: 700; letter-spacing: 0.25em; }}
table {{ width: calc(100% - 2px); margin: 0 auto; border-collapse: collapse; table-layout: fixed; border: 1px solid #000; }}
th, td {{ border: 1px solid #000; padding: 5px 7px; vertical-align: middle; word-break: break-word; }}
tr.data-row td {{ height: 30px; min-height: 30px; }}
tr.h-9 td {{ height: 34px; }}
p {{ margin: 6px 0 0; font-size: 10.5px; color: #333; }}
.no-print, .print\:hidden {{ display: none !important; }}
.text-center {{ text-align: center; }}
.text-right {{ text-align: right; }}
.font-semibold {{ font-weight: 600; }}
.font-bold {{ font-weight: 700; }}
</style></head><body>{inner_html}</body></html>"#
    )
}

fn wrap_image_to_pdf(img_path: &Path, cache_dir: &Path, key: &str) -> Result<PathBuf, String> {
    let img_url = path_to_file_url(img_path);
    let html = format!(
        r#"<!doctype html><html><head><meta charset="utf-8" />
<style>@page {{ size: A4 portrait; margin: 8mm; }} body {{ margin: 0; display: flex; justify-content: center; align-items: flex-start; background: #fff; }} img {{ max-width: 100%; max-height: 278mm; width: auto; height: auto; object-fit: contain; }}</style>
</head><body><img src="{img_url}" /></body></html>"#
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
        return sibling.is_file().then_some(sibling);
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

    // 跨平台纯 Rust 兜底（Windows / macOS 未安装 pdfunite/gs 时依然无损合并）
    merge_pdfs_pure_rust(inputs, output)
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

pub fn build_booklet_pdf(
    sections: &[BookletSectionData],
    include_originals: bool,
    save_paper: bool,
) -> Result<BookletOutput, String> {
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
            if render_html_to_pdf(&wrap_sheet_html(inner), &html_path, &pdf_path).is_ok() {
                pdfs.push(pdf_path);
            }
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

    let rel_path = format!("data/preview_cache/booklets/booklet_{run_id}.pdf");
    let out_path = PathBuf::from(&rel_path);
    merge_pdfs(&pdfs, &out_path)?;
    let abs_path = std::fs::canonicalize(&out_path).unwrap_or(out_path);

    Ok(BookletOutput {
        rel_path,
        abs_path,
        original_count,
        skipped_count,
    })
}

/// 用系统默认 PDF 查看器打开文件（macOS 预览 / Windows Edge / Linux 默认查看器），供 Tauri 桌面端原生打印。
pub fn open_file_in_os(path: &Path) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    let status = Command::new("open").arg(path).status();
    #[cfg(target_os = "windows")]
    let status = Command::new("cmd")
        .args(["/C", "start", ""])
        .arg(path)
        .status();
    #[cfg(all(not(target_os = "macos"), not(target_os = "windows")))]
    let status = Command::new("xdg-open").arg(path).status();

    match status {
        Ok(s) if s.success() => Ok(()),
        Ok(s) => Err(format!("open pdf viewer exited with {s}")),
        Err(e) => Err(format!("failed to launch pdf viewer: {e}")),
    }
}
