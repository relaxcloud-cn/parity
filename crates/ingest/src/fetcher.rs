use std::path::{Path, PathBuf};
use std::time::Duration;

use reqwest::Client;
use reqwest::redirect::Policy;

use crate::browser_fetch::{is_likely_document_link, render_spa_with_chromium};
use crate::cdp_fetch::fetch_invoice_with_cdp;
use crate::error::IngestError;
use crate::url_guard::{
    extract_whitelisted_links, validate_download_url, validate_public_https_url,
};

const MAX_DOWNLOAD_BYTES: usize = 20 * 1024 * 1024;
const MAX_REDIRECTS: usize = 5;

/// 安全外链抓取结果（区分直接落盘的二进制票据与需人工下载的 SPA 着陆页）
#[derive(Debug, Clone)]
pub struct FetchedFile {
    pub final_url: String,
    pub content_type: String,
    pub saved_path: Option<PathBuf>,
    pub discovered_links: Vec<String>,
    pub untrusted_text_preview: Option<String>,
    pub used_browser_fallback: bool,
    pub needs_manual_download: bool,
    pub manual_reason: Option<String>,
}

fn infer_extension(content_type: &str, url: &reqwest::Url) -> &'static str {
    let ct = content_type.to_ascii_lowercase();
    if ct.contains("pdf") {
        return "pdf";
    }
    if ct.contains("ofd") || ct.contains("zip") {
        return "ofd";
    }
    if ct.contains("xml") {
        return "xml";
    }
    match Path::new(url.path()).extension().and_then(|e| e.to_str()) {
        Some(ext) if ext.eq_ignore_ascii_case("ofd") => "ofd",
        Some(ext) if ext.eq_ignore_ascii_case("pdf") => "pdf",
        _ => "bin",
    }
}

fn is_binary_invoice(content_type: &str, bytes: &[u8]) -> bool {
    let ct = content_type.to_ascii_lowercase();
    ct.contains("pdf")
        || ct.contains("ofd")
        || ct.contains("octet-stream")
        || bytes.starts_with(b"%PDF")
        || bytes.starts_with(b"PK")
}

async fn http_get_whitelisted(
    client: &Client,
    raw_url: &str,
    allowed_domains: &[String],
) -> Result<(reqwest::Url, String, Vec<u8>), IngestError> {
    let mut current_url = validate_download_url(raw_url, allowed_domains)?;
    for _ in 0..=MAX_REDIRECTS {
        let resp = client.get(current_url.clone()).send().await?;
        if resp.status().is_redirection() {
            let loc = resp
                .headers()
                .get(reqwest::header::LOCATION)
                .and_then(|v| v.to_str().ok())
                .ok_or_else(|| IngestError::UnsafeUrl("redirect missing location".to_string()))?;
            let next = current_url
                .join(loc)
                .map_err(|e| IngestError::UnsafeUrl(format!("invalid redirect: {e}")))?;
            current_url = validate_download_url(next.as_str(), allowed_domains)?;
            continue;
        }
        let content_type = resp
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("application/octet-stream")
            .to_string();
        let bytes = resp.bytes().await?;
        if bytes.len() > MAX_DOWNLOAD_BYTES {
            return Err(IngestError::FileTooLarge {
                limit_bytes: MAX_DOWNLOAD_BYTES,
            });
        }
        return Ok((current_url, content_type, bytes.to_vec()));
    }
    Err(IngestError::UnsafeUrl(format!(
        "exceeded max redirects ({MAX_REDIRECTS})"
    )))
}

fn save_binary_file(
    download_dir: &Path,
    content_type: &str,
    url: &reqwest::Url,
    bytes: &[u8],
) -> Result<PathBuf, IngestError> {
    std::fs::create_dir_all(download_dir)?;
    let ext = infer_extension(content_type, url);
    let filename = format!("fetched_{}.{ext}", uuid::Uuid::new_v4().simple());
    let target = download_dir.join(filename);
    std::fs::write(&target, bytes)?;
    Ok(target)
}

async fn http_get_public_https(
    client: &Client,
    raw_url: &str,
    referer: &str,
) -> Result<(reqwest::Url, String, Vec<u8>), IngestError> {
    let mut current_url = validate_public_https_url(raw_url)?;
    for _ in 0..=MAX_REDIRECTS {
        let resp = client
            .get(current_url.clone())
            .header(reqwest::header::REFERER, referer)
            .send()
            .await?;
        if resp.status().is_redirection() {
            let loc = resp
                .headers()
                .get(reqwest::header::LOCATION)
                .and_then(|v| v.to_str().ok())
                .ok_or_else(|| IngestError::UnsafeUrl("redirect missing location".to_string()))?;
            let next = current_url
                .join(loc)
                .map_err(|e| IngestError::UnsafeUrl(format!("invalid redirect: {e}")))?;
            current_url = validate_public_https_url(next.as_str())?;
            continue;
        }
        let content_type = resp
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("application/octet-stream")
            .to_string();
        let bytes = resp.bytes().await?;
        if bytes.len() > MAX_DOWNLOAD_BYTES {
            return Err(IngestError::FileTooLarge {
                limit_bytes: MAX_DOWNLOAD_BYTES,
            });
        }
        return Ok((current_url, content_type, bytes.to_vec()));
    }
    Err(IngestError::UnsafeUrl(format!(
        "exceeded max redirects ({MAX_REDIRECTS})"
    )))
}

fn save_captured_invoice(
    download_dir: &Path,
    ext: &str,
    bytes: &[u8],
) -> Result<PathBuf, IngestError> {
    std::fs::create_dir_all(download_dir)?;
    let filename = format!("fetched_{}.{ext}", uuid::Uuid::new_v4().simple());
    let target = download_dir.join(filename);
    std::fs::write(&target, bytes)?;
    Ok(target)
}

async fn try_cdp_browser_download(
    client: &Client,
    final_url: &reqwest::Url,
    content_type: &str,
    download_dir: &Path,
) -> Option<FetchedFile> {
    let cdp = fetch_invoice_with_cdp(final_url.as_str()).await?;
    if cdp.blocked_by_verification {
        return Some(FetchedFile {
            final_url: final_url.to_string(),
            content_type: content_type.to_string(),
            saved_path: None,
            discovered_links: cdp.discovered_doc_urls,
            untrusted_text_preview: Some(cdp.rendered_text_preview),
            used_browser_fallback: true,
            needs_manual_download: true,
            manual_reason: Some(
                "页面触发人机校验或安全验证，请在窗口中完成验证后点击下载原件".to_string(),
            ),
        });
    }
    if let Some((bytes, ext)) = cdp.saved_bytes
        && let Ok(target) = save_captured_invoice(download_dir, ext, &bytes)
    {
        let mime = if ext == "pdf" {
            "application/pdf"
        } else {
            "application/ofd"
        };
        return Some(FetchedFile {
            final_url: final_url.to_string(),
            content_type: mime.to_string(),
            saved_path: Some(target),
            discovered_links: cdp.discovered_doc_urls,
            untrusted_text_preview: Some(cdp.rendered_text_preview),
            used_browser_fallback: true,
            needs_manual_download: false,
            manual_reason: None,
        });
    }
    for doc_url in &cdp.discovered_doc_urls {
        if let Ok((doc_final, doc_ct, doc_bytes)) =
            http_get_public_https(client, doc_url, final_url.as_str()).await
            && is_binary_invoice(&doc_ct, &doc_bytes)
            && let Ok(target) = save_binary_file(download_dir, &doc_ct, &doc_final, &doc_bytes)
        {
            return Some(FetchedFile {
                final_url: doc_final.to_string(),
                content_type: doc_ct,
                saved_path: Some(target),
                discovered_links: cdp.discovered_doc_urls,
                untrusted_text_preview: Some(cdp.rendered_text_preview),
                used_browser_fallback: true,
                needs_manual_download: false,
                manual_reason: None,
            });
        }
    }
    Some(FetchedFile {
        final_url: final_url.to_string(),
        content_type: content_type.to_string(),
        saved_path: None,
        discovered_links: cdp.discovered_doc_urls,
        untrusted_text_preview: Some(cdp.rendered_text_preview),
        used_browser_fallback: true,
        needs_manual_download: true,
        manual_reason: Some("云端发票页需在浏览器窗口中完成操作并下载 PDF/OFD 原件".to_string()),
    })
}

async fn try_spa_browser_fallback(
    client: &Client,
    final_url: &reqwest::Url,
    content_type: String,
    allowed_domains: &[String],
    download_dir: &Path,
) -> Option<FetchedFile> {
    if let Some(cdp_file) =
        try_cdp_browser_download(client, final_url, &content_type, download_dir).await
    {
        return Some(cdp_file);
    }
    let spa = render_spa_with_chromium(final_url.as_str(), allowed_domains).await?;
    if spa.blocked_by_verification {
        return Some(FetchedFile {
            final_url: final_url.to_string(),
            content_type,
            saved_path: None,
            discovered_links: spa.discovered_links,
            untrusted_text_preview: Some(spa.rendered_text_preview),
            used_browser_fallback: true,
            needs_manual_download: true,
            manual_reason: Some(
                "页面触发人机校验或安全验证，请在窗口中完成验证后点击下载原件".to_string(),
            ),
        });
    }
    if let Some(doc_url) = spa
        .discovered_links
        .iter()
        .find(|u| is_likely_document_link(u))
        && let Ok((doc_final, doc_ct, doc_bytes)) =
            http_get_whitelisted(client, doc_url, allowed_domains).await
        && is_binary_invoice(&doc_ct, &doc_bytes)
        && let Ok(target) = save_binary_file(download_dir, &doc_ct, &doc_final, &doc_bytes)
    {
        return Some(FetchedFile {
            final_url: doc_final.to_string(),
            content_type: doc_ct,
            saved_path: Some(target),
            discovered_links: spa.discovered_links,
            untrusted_text_preview: Some(spa.rendered_text_preview),
            used_browser_fallback: true,
            needs_manual_download: false,
            manual_reason: None,
        });
    }
    Some(FetchedFile {
        final_url: final_url.to_string(),
        content_type,
        saved_path: None,
        discovered_links: spa.discovered_links,
        untrusted_text_preview: Some(spa.rendered_text_preview),
        used_browser_fallback: true,
        needs_manual_download: true,
        manual_reason: Some("云端发票页需在浏览器窗口中点击下载按钮获取 PDF/OFD 原件".to_string()),
    })
}

/// 带白名单与逐跳防 SSRF 校验的云端发票短链下载器（支持直链 + 无头浏览器 SPA 自动渲染）
pub async fn fetch_whitelisted_invoice(
    raw_url: &str,
    allowed_domains: &[String],
    download_dir: &Path,
) -> Result<FetchedFile, IngestError> {
    let client = Client::builder()
        .redirect(Policy::none())
        .timeout(Duration::from_secs(20))
        .build()?;

    let (final_url, content_type, bytes) =
        http_get_whitelisted(&client, raw_url, allowed_domains).await?;

    if is_binary_invoice(&content_type, &bytes) {
        let target = save_binary_file(download_dir, &content_type, &final_url, &bytes)?;
        return Ok(FetchedFile {
            final_url: final_url.to_string(),
            content_type,
            saved_path: Some(target),
            discovered_links: Vec::new(),
            untrusted_text_preview: None,
            used_browser_fallback: false,
            needs_manual_download: false,
            manual_reason: None,
        });
    }

    let body_text = String::from_utf8_lossy(&bytes).into_owned();
    let discovered_links = extract_whitelisted_links(&body_text, allowed_domains);
    let preview: String = body_text.chars().take(2000).collect();

    if discovered_links.iter().any(|u| is_likely_document_link(u)) {
        return Ok(FetchedFile {
            final_url: final_url.to_string(),
            content_type,
            saved_path: None,
            discovered_links,
            untrusted_text_preview: Some(preview),
            used_browser_fallback: false,
            needs_manual_download: false,
            manual_reason: None,
        });
    }

    if let Some(spa_file) = try_spa_browser_fallback(
        &client,
        &final_url,
        content_type.clone(),
        allowed_domains,
        download_dir,
    )
    .await
    {
        return Ok(spa_file);
    }

    Ok(FetchedFile {
        final_url: final_url.to_string(),
        content_type,
        saved_path: None,
        discovered_links,
        untrusted_text_preview: Some(preview),
        used_browser_fallback: false,
        needs_manual_download: true,
        manual_reason: Some("该云端发票为前端动态页，请点击打开链接下载原件后上传替换".to_string()),
    })
}
