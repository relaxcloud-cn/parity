use std::path::{Path, PathBuf};
use std::time::Duration;

use reqwest::Client;
use reqwest::redirect::Policy;

use crate::error::IngestError;
use crate::url_guard::{extract_whitelisted_links, validate_download_url};

const MAX_DOWNLOAD_BYTES: usize = 20 * 1024 * 1024;
const MAX_REDIRECTS: usize = 5;

/// 安全外链抓取结果（区分直接落盘的二进制票据与需二次解析的着陆页）
#[derive(Debug, Clone)]
pub struct FetchedFile {
    pub final_url: String,
    pub content_type: String,
    pub saved_path: Option<PathBuf>,
    pub discovered_links: Vec<String>,
    pub untrusted_text_preview: Option<String>,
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

/// 带白名单与逐跳防 SSRF 校验的云端发票短链下载器（支持诺诺/百望等短链）
pub async fn fetch_whitelisted_invoice(
    raw_url: &str,
    allowed_domains: &[String],
    download_dir: &Path,
) -> Result<FetchedFile, IngestError> {
    let mut current_url = validate_download_url(raw_url, allowed_domains)?;
    let client = Client::builder()
        .redirect(Policy::none())
        .timeout(Duration::from_secs(20))
        .build()?;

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

        let is_binary_doc = content_type.to_ascii_lowercase().contains("pdf")
            || content_type.to_ascii_lowercase().contains("ofd")
            || content_type.to_ascii_lowercase().contains("octet-stream")
            || bytes.starts_with(b"%PDF")
            || bytes.starts_with(b"PK");

        if is_binary_doc {
            std::fs::create_dir_all(download_dir)?;
            let ext = infer_extension(&content_type, &current_url);
            let filename = format!("fetched_{}.{ext}", uuid::Uuid::new_v4().simple());
            let target = download_dir.join(filename);
            std::fs::write(&target, &bytes)?;
            return Ok(FetchedFile {
                final_url: current_url.to_string(),
                content_type,
                saved_path: Some(target),
                discovered_links: Vec::new(),
                untrusted_text_preview: None,
            });
        }

        let body_text = String::from_utf8_lossy(&bytes).into_owned();
        let discovered_links = extract_whitelisted_links(&body_text, allowed_domains);
        let preview: String = body_text.chars().take(2000).collect();
        return Ok(FetchedFile {
            final_url: current_url.to_string(),
            content_type,
            saved_path: None,
            discovered_links,
            untrusted_text_preview: Some(preview),
        });
    }

    Err(IngestError::UnsafeUrl(format!(
        "exceeded max redirects ({MAX_REDIRECTS})"
    )))
}
