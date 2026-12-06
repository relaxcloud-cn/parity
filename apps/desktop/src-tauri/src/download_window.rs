use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

use invoice_core::model::default_allowed_download_domains;
use invoice_ingest::url_guard::validate_download_url;
use serde::Serialize;
use tauri::webview::DownloadEvent;
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

const DOWNLOAD_WINDOW_LABEL: &str = "invoice-cloud-download";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InvoiceDownloadedEvent {
    pub invoice_id: String,
    pub saved_path: String,
    pub file_name: String,
}

fn infer_file_name(url: &tauri::Url, fallback_name: &str) -> String {
    let raw = url
        .path_segments()
        .and_then(Iterator::last)
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(fallback_name);
    let sanitized: String = raw
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_') {
                c
            } else {
                '_'
            }
        })
        .collect();
    if sanitized.contains('.') {
        sanitized
    } else {
        format!("{sanitized}.pdf")
    }
}

fn build_download_target(download_dir: &PathBuf, url: &tauri::Url) -> (PathBuf, String) {
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis());
    let file_name = format!("cloud_{ts}_{}", infer_file_name(url, "invoice.pdf"));
    let target = download_dir.join(&file_name);
    (target, file_name)
}

/// 打开受白名单约束的内置可见下载窗口，用户完成页面校验并点击下载后自动接管 PDF/OFD 落盘
pub fn open_whitelisted_download_window(
    app: &AppHandle,
    raw_url: &str,
    invoice_id: String,
    download_dir: PathBuf,
) -> Result<(), String> {
    let allowed = default_allowed_download_domains();
    let validated = validate_download_url(raw_url, &allowed).map_err(|e| e.to_string())?;
    let tauri_url = tauri::Url::parse(validated.as_str()).map_err(|e| e.to_string())?;

    if let Some(existing) = app.get_webview_window(DOWNLOAD_WINDOW_LABEL) {
        let _ = existing.close();
    }

    let _ = std::fs::create_dir_all(&download_dir);
    let app_handle = app.clone();
    let pending_name = Arc::new(Mutex::new(String::new()));

    WebviewWindowBuilder::new(app, DOWNLOAD_WINDOW_LABEL, WebviewUrl::External(tauri_url))
        .title("云端发票下载（下载后自动入账）")
        .inner_size(980.0, 740.0)
        .center()
        .on_download(move |webview, event| {
            match event {
                DownloadEvent::Requested { url, destination } => {
                    let (target, name) = build_download_target(&download_dir, &url);
                    if let Ok(mut guard) = pending_name.lock() {
                        *guard = name;
                    }
                    *destination = target;
                }
                DownloadEvent::Finished { path, success, .. } => {
                    if success && let Some(saved) = path {
                        let file_name = pending_name
                            .lock()
                            .ok()
                            .map(|g| g.clone())
                            .filter(|s| !s.is_empty())
                            .unwrap_or_else(|| "invoice.pdf".to_string());
                        let _ = app_handle.emit(
                            "invoice-cloud-downloaded",
                            InvoiceDownloadedEvent {
                                invoice_id: invoice_id.clone(),
                                saved_path: saved.to_string_lossy().to_string(),
                                file_name,
                            },
                        );
                        let _ = webview.window().close();
                    }
                }
                _ => {}
            }
            true
        })
        .build()
        .map_err(|e| format!("failed to open download window: {e}"))?;

    Ok(())
}
