use std::net::IpAddr;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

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

fn validate_public_https_url(raw_url: &str) -> Result<tauri::Url, String> {
    let url = tauri::Url::parse(raw_url.trim()).map_err(|e| format!("无效链接：{e}"))?;
    if url.scheme() != "https" {
        return Err("仅允许打开 HTTPS 协议的开票或下载页面".to_string());
    }
    let Some(host) = url.host_str() else {
        return Err("链接缺少有效域名".to_string());
    };
    let lower = host.to_ascii_lowercase();
    if lower == "localhost" || lower.ends_with(".local") || lower.ends_with(".internal") {
        return Err("禁止访问本机或内网地址".to_string());
    }
    if let Ok(ip) = lower.parse::<IpAddr>() {
        let forbidden = match ip {
            IpAddr::V4(v4) => {
                v4.is_private()
                    || v4.is_loopback()
                    || v4.is_link_local()
                    || v4.is_unspecified()
                    || v4.is_broadcast()
            }
            IpAddr::V6(v6) => v6.is_loopback() || v6.is_unspecified() || v6.is_unique_local(),
        };
        if forbidden {
            return Err("禁止访问内网或回环 IP 地址".to_string());
        }
    }
    Ok(url)
}

/// 打开内置可见浏览器下载窗口，用户完成页面输入/校验并点击下载后自动接管 PDF/OFD 落盘
pub fn open_whitelisted_download_window(
    app: &AppHandle,
    raw_url: &str,
    invoice_id: String,
    download_dir: PathBuf,
) -> Result<(), String> {
    let tauri_url = validate_public_https_url(raw_url)?;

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
