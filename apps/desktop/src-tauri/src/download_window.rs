use std::net::IpAddr;
use std::path::{Path, PathBuf};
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

fn build_download_target(download_dir: &Path, url: &tauri::Url) -> (PathBuf, String) {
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

#[derive(Debug, Clone, Default)]
pub struct BillingAutofill {
    pub buyer_name: Option<String>,
    pub buyer_tax_id: Option<String>,
}

fn build_autofill_script(autofill: &BillingAutofill) -> Option<String> {
    let name = autofill.buyer_name.as_deref().unwrap_or("").trim();
    let tax_id = autofill.buyer_tax_id.as_deref().unwrap_or("").trim();
    if name.is_empty() && tax_id.is_empty() {
        return None;
    }
    let name_js = serde_json::to_string(name).ok()?;
    let tax_js = serde_json::to_string(tax_id).ok()?;
    Some(format!(
        r#"(function(){{
  const NAME = {name_js};
  const TAX = {tax_js};
  const TAX_RE = /税号|纳税人识别号|社会信用代码|tax.?id|tax.?no|nsrsbh/i;
  const NAME_RE = /发票抬头|购方名称|购买方名称|公司名称|单位名称|企业名称|抬头|buyer.?name/i;
  const EXCLUDE_NAME_RE = /税号|地址|电话|银行|账号|邮箱|手机|email|phone|addr|bank/i;
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
  function fill(el, val) {{
    if (!val || !setter || el.value || el.dataset.parityFilled) return false;
    setter.call(el, val);
    el.dataset.parityFilled = '1';
    el.dispatchEvent(new Event('input', {{ bubbles: true }}));
    el.dispatchEvent(new Event('change', {{ bubbles: true }}));
    return true;
  }}
  function hintOf(el) {{
    const parts = [el.placeholder, el.getAttribute('aria-label'), el.name, el.id];
    if (el.id) {{
      const lb = document.querySelector('label[for="' + CSS.escape(el.id) + '"]');
      if (lb) parts.push(lb.textContent);
    }}
    const wrap = el.closest('label');
    if (wrap) parts.push(wrap.textContent);
    const prev = el.previousElementSibling;
    if (prev && prev.textContent && prev.textContent.length < 40) parts.push(prev.textContent);
    return parts.filter(Boolean).join(' ');
  }}
  let doneName = !NAME, doneTax = !TAX;
  function scan() {{
    const inputs = document.querySelectorAll('input');
    for (const el of inputs) {{
      const t = (el.type || 'text').toLowerCase();
      if (!['text', 'search', ''].includes(t) || el.disabled || el.readOnly) continue;
      if (el.value || el.dataset.parityFilled) continue;
      const hint = hintOf(el);
      if (!doneTax && TAX_RE.test(hint)) {{
        if (fill(el, TAX)) doneTax = true;
      }} else if (!doneName && NAME_RE.test(hint) && !EXCLUDE_NAME_RE.test(hint)) {{
        if (fill(el, NAME)) doneName = true;
      }}
    }}
    return doneName && doneTax;
  }}
  function start() {{
    if (scan()) return;
    const obs = new MutationObserver(() => {{ if (scan()) obs.disconnect(); }});
    if (document.documentElement) {{
      obs.observe(document.documentElement, {{ childList: true, subtree: true }});
      setTimeout(() => obs.disconnect(), 15000);
    }}
  }}
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
  window.addEventListener('load', scan);
}})();"#
    ))
}

/// 打开内置可见浏览器下载窗口，用户完成页面输入/校验并点击下载后自动接管 PDF/OFD 落盘
pub fn open_whitelisted_download_window(
    app: &AppHandle,
    raw_url: &str,
    invoice_id: String,
    download_dir: PathBuf,
    autofill: BillingAutofill,
) -> Result<(), String> {
    let tauri_url = validate_public_https_url(raw_url)?;

    if let Some(existing) = app.get_webview_window(DOWNLOAD_WINDOW_LABEL) {
        let _ = existing.close();
    }

    let _ = std::fs::create_dir_all(&download_dir);
    let app_handle = app.clone();
    let pending_name = Arc::new(Mutex::new(String::new()));

    let mut builder =
        WebviewWindowBuilder::new(app, DOWNLOAD_WINDOW_LABEL, WebviewUrl::External(tauri_url))
            .title("云端发票下载（下载后自动入账）")
            .inner_size(980.0, 740.0)
            .center();
    if let Some(script) = build_autofill_script(&autofill) {
        builder = builder.initialization_script(script);
    }
    builder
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
