use std::path::Path;
use std::process::Stdio;
use std::time::Duration;

use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::{Child, Command};

use crate::browser_fetch::{
    detect_verification_gate, find_chromium_binary, is_likely_document_link, strip_html_for_preview,
};
use crate::cdp_ws::{CdpConn, decode_base64};

const MAX_CAPTURED_BYTES: usize = 20 * 1024 * 1024;
const SMART_CLICK_DOWNLOAD_JS: &str = r#"(function(){
  const EXCLUDE = /app|客户端|小程序|微信|支付宝|客服|帮助|指南|教程|安卓|ios/i;
  const TIERS = [
    /下载\s*pdf|pdf\s*下载|保存\s*pdf|下载电子发票|下载发票|版式文件下载|下载版式/i,
    /下载\s*ofd|ofd\s*下载/i,
    /下载原件|立即下载|点击下载|文件下载/i
  ];
  function docs() {
    const list = [document];
    for (const f of document.querySelectorAll('iframe')) {
      try { if (f.contentDocument) list.push(f.contentDocument); } catch (_) {}
    }
    return list;
  }
  function visible(el) {
    const r = el.getBoundingClientRect();
    return r.width > 4 && r.height > 4;
  }
  const candidates = [];
  for (const d of docs()) {
    for (const el of d.querySelectorAll('button,a,[role="button"],.btn,[class*="btn"],[class*="download"],span,div')) {
      const tag = el.tagName.toLowerCase();
      if ((tag === 'div' || tag === 'span') && el.querySelector('button,a,[role="button"]')) continue;
      const txt = (el.innerText || el.textContent || '').trim().replace(/\s+/g, ' ');
      if (!txt || txt.length > 24 || EXCLUDE.test(txt) || !visible(el)) continue;
      const isInteractive = tag === 'button' || tag === 'a' || el.getAttribute('role') === 'button';
      for (let i = 0; i < TIERS.length; i++) {
        if (TIERS[i].test(txt)) {
          candidates.push({ tier: i, rank: isInteractive ? 0 : 1, kids: el.children.length, len: txt.length, el, txt });
          break;
        }
      }
    }
  }
  candidates.sort((a, b) => a.tier - b.tier || a.rank - b.rank || a.kids - b.kids || a.len - b.len);
  if (candidates.length > 0) {
    candidates[0].el.click();
    return candidates[0].txt;
  }
  return null;
})()"#;

#[derive(Debug, Clone)]
pub struct CdpFetchOutcome {
    pub saved_bytes: Option<(Vec<u8>, &'static str)>,
    pub discovered_doc_urls: Vec<String>,
    pub blocked_by_verification: bool,
    pub rendered_text_preview: String,
}

#[derive(Default)]
struct CdpCollector {
    binary_reqs: Vec<(String, String)>,
    json_reqs: Vec<String>,
    load_fired: bool,
}

impl CdpCollector {
    fn on_event(&mut self, ev: &Value) {
        let method = ev.get("method").and_then(Value::as_str).unwrap_or("");
        if method == "Page.loadEventFired" {
            self.load_fired = true;
            return;
        }
        if method != "Network.responseReceived" {
            return;
        }
        let Some(params) = ev.get("params") else {
            return;
        };
        let Some(req_id) = params.get("requestId").and_then(Value::as_str) else {
            return;
        };
        let Some(resp) = params.get("response") else {
            return;
        };
        let status = resp.get("status").and_then(Value::as_u64).unwrap_or(0);
        if !(200..300).contains(&status) {
            return;
        }
        let mime = resp
            .get("mimeType")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_ascii_lowercase();
        let url = resp.get("url").and_then(Value::as_str).unwrap_or("");
        if mime.contains("pdf")
            || mime.contains("ofd")
            || (mime.contains("octet-stream") && is_likely_document_link(url))
        {
            self.binary_reqs.push((req_id.to_string(), mime));
        } else if mime.contains("json") && self.json_reqs.len() < 24 {
            self.json_reqs.push(req_id.to_string());
        }
    }
}

fn is_doc_json_key(key: &str) -> bool {
    let k = key.to_ascii_lowercase();
    let bad = ["logo", "icon", "avatar", "thumb", "guide", "help", "app"];
    if bad.iter().any(|b| k.contains(b)) {
        return false;
    }
    let good = [
        "pdf",
        "ofd",
        "download",
        "fileurl",
        "file_url",
        "downurl",
        "down_url",
        "invoiceurl",
        "invoice_url",
    ];
    good.iter().any(|g| k.contains(g))
}

/// 从诺诺/百望/航信/票通等平台接口 JSON 中递归提取候选 PDF/OFD 下载链接
pub fn extract_doc_urls_from_json(val: &Value, out: &mut Vec<String>) {
    fn walk(v: &Value, key_hint: Option<&str>, out: &mut Vec<String>) {
        match v {
            Value::Object(map) => {
                for (k, child) in map {
                    walk(child, Some(k.as_str()), out);
                }
            }
            Value::Array(items) => {
                for item in items {
                    walk(item, key_hint, out);
                }
            }
            Value::String(s) => {
                let trimmed = s.trim();
                if (trimmed.starts_with("https://") || trimmed.starts_with("http://127.0.0.1:"))
                    && (key_hint.is_some_and(is_doc_json_key) || is_likely_document_link(trimmed))
                    && !out.iter().any(|u| u == trimmed)
                {
                    out.push(trimmed.to_string());
                }
            }
            _ => {}
        }
    }
    walk(val, None, out);
    out.sort_by_key(|u| {
        let lower = u.to_ascii_lowercase();
        if lower.contains(".pdf") || lower.contains("pdf") {
            0
        } else if lower.contains(".ofd") || lower.contains("ofd") {
            1
        } else {
            2
        }
    });
}

fn sniff_invoice_ext(bytes: &[u8], mime_hint: &str) -> Option<&'static str> {
    if bytes.is_empty() || bytes.len() > MAX_CAPTURED_BYTES {
        return None;
    }
    if bytes.starts_with(b"%PDF") {
        return Some("pdf");
    }
    if bytes.starts_with(b"PK") {
        return Some(if mime_hint.contains("pdf") {
            "pdf"
        } else {
            "ofd"
        });
    }
    None
}

fn read_downloaded_invoice(dl_dir: &Path) -> Option<(Vec<u8>, &'static str)> {
    let entries = std::fs::read_dir(dl_dir).ok()?;
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
        let is_partial = path
            .extension()
            .is_some_and(|e| e.eq_ignore_ascii_case("crdownload") || e.eq_ignore_ascii_case("tmp"));
        if is_partial || name.starts_with('.') {
            continue;
        }
        if let Ok(bytes) = std::fs::read(&path)
            && let Some(ext) = sniff_invoice_ext(&bytes, name)
        {
            return Some((bytes, ext));
        }
    }
    None
}

async fn spawn_cdp_chromium(user_dir: &Path) -> Option<(Child, u16, String)> {
    let bin = find_chromium_binary()?;
    let mut cmd = Command::new(bin);
    cmd.args([
        "--headless=new",
        "--remote-debugging-port=0",
        "--disable-gpu",
        "--no-sandbox",
        "--disable-extensions",
        "--disable-dev-shm-usage",
    ])
    .arg(format!("--user-data-dir={}", user_dir.display()))
    .arg("about:blank")
    .stdin(Stdio::null())
    .stdout(Stdio::null())
    .stderr(Stdio::piped())
    .kill_on_drop(true);

    let mut child = cmd.spawn().ok()?;
    let stderr = child.stderr.take()?;
    let mut lines = BufReader::new(stderr).lines();
    let deadline = tokio::time::Instant::now() + Duration::from_secs(15);
    while let Some(rem) = deadline.checked_duration_since(tokio::time::Instant::now()) {
        let line = tokio::time::timeout(rem, lines.next_line())
            .await
            .ok()?
            .ok()??;
        if let Some(pos) = line.find("ws://127.0.0.1:") {
            let browser_ws = line[pos..].trim().to_string();
            let rest = &browser_ws["ws://127.0.0.1:".len()..];
            let port_str = rest.split('/').next().unwrap_or("");
            if let Ok(port) = port_str.parse::<u16>() {
                return Some((child, port, browser_ws));
            }
        }
    }
    let _ = child.kill().await;
    None
}

async fn resolve_page_ws_url(port: u16) -> Option<String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(3))
        .build()
        .ok()?;
    let list_url = format!("http://127.0.0.1:{port}/json/list");
    let items: Vec<Value> = client.get(&list_url).send().await.ok()?.json().await.ok()?;
    items
        .into_iter()
        .find(|t| t.get("type").and_then(Value::as_str) == Some("page"))
        .and_then(|t| {
            t.get("webSocketDebuggerUrl")
                .and_then(Value::as_str)
                .map(ToString::to_string)
        })
}

async fn fetch_binary_from_cdp(
    conn: &mut CdpConn,
    collector: &mut CdpCollector,
) -> Option<(Vec<u8>, &'static str)> {
    let pending = std::mem::take(&mut collector.binary_reqs);
    for (req_id, mime) in pending {
        let reply = conn
            .call(
                "Network.getResponseBody",
                json!({ "requestId": req_id }),
                Duration::from_secs(3),
                &mut |ev| collector.on_event(ev),
            )
            .await;
        let Some(val) = reply else { continue };
        let body = val.get("body").and_then(Value::as_str).unwrap_or("");
        let is_b64 = val
            .get("base64Encoded")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        let bytes = if is_b64 {
            decode_base64(body)
        } else {
            Some(body.as_bytes().to_vec())
        };
        if let Some(b) = bytes
            && let Some(ext) = sniff_invoice_ext(&b, &mime)
        {
            return Some((b, ext));
        }
    }
    None
}

async fn harvest_json_doc_urls(
    conn: &mut CdpConn,
    collector: &mut CdpCollector,
    out: &mut Vec<String>,
) {
    let pending = std::mem::take(&mut collector.json_reqs);
    for req_id in pending {
        let reply = conn
            .call(
                "Network.getResponseBody",
                json!({ "requestId": req_id }),
                Duration::from_secs(2),
                &mut |ev| collector.on_event(ev),
            )
            .await;
        let Some(val) = reply else { continue };
        let body = val.get("body").and_then(Value::as_str).unwrap_or("");
        if let Ok(parsed) = serde_json::from_str::<Value>(body) {
            extract_doc_urls_from_json(&parsed, out);
        }
    }
}

async fn drain_events(conn: &mut CdpConn, collector: &mut CdpCollector, max_wait: Duration) {
    let deadline = tokio::time::Instant::now() + max_wait;
    let mut loaded_at: Option<tokio::time::Instant> = None;
    while let Some(rem) = deadline.checked_duration_since(tokio::time::Instant::now()) {
        let step = rem.min(Duration::from_millis(250));
        if let Some(ev) = conn.recv_json(step).await {
            collector.on_event(&ev);
        }
        if !collector.binary_reqs.is_empty() {
            break;
        }
        if collector.load_fired {
            let t = *loaded_at.get_or_insert_with(tokio::time::Instant::now);
            if t.elapsed() >= Duration::from_millis(1200) {
                break;
            }
        }
    }
}

async fn wait_for_download_or_network(
    conn: &mut CdpConn,
    collector: &mut CdpCollector,
    dl_dir: &Path,
    max_wait: Duration,
) -> Option<(Vec<u8>, &'static str)> {
    let deadline = tokio::time::Instant::now() + max_wait;
    while let Some(rem) = deadline.checked_duration_since(tokio::time::Instant::now()) {
        if let Some(file) = read_downloaded_invoice(dl_dir) {
            return Some(file);
        }
        if let Some(ev) = conn.recv_json(rem.min(Duration::from_millis(250))).await {
            collector.on_event(&ev);
        }
        if !collector.binary_reqs.is_empty()
            && let Some(file) = fetch_binary_from_cdp(conn, collector).await
        {
            return Some(file);
        }
    }
    read_downloaded_invoice(dl_dir)
}

/// 通过本机 Chromium CDP 渲染电票页、截获接口直链或自动点击下载按钮（命中风控立即中止）
pub async fn fetch_invoice_with_cdp(target_url: &str) -> Option<CdpFetchOutcome> {
    let tag = uuid::Uuid::new_v4().simple().to_string();
    let base_tmp = std::env::temp_dir().join(format!("invoice_cdp_{tag}"));
    let user_dir = base_tmp.join("profile");
    let dl_dir = base_tmp.join("downloads");
    std::fs::create_dir_all(&user_dir).ok()?;
    std::fs::create_dir_all(&dl_dir).ok()?;

    let outcome = run_cdp_session(target_url, &user_dir, &dl_dir).await;
    let _ = std::fs::remove_dir_all(&base_tmp);
    outcome
}

async fn run_cdp_session(
    target_url: &str,
    user_dir: &Path,
    dl_dir: &Path,
) -> Option<CdpFetchOutcome> {
    let (mut child, port, browser_ws) = spawn_cdp_chromium(user_dir).await?;
    let mut browser_conn = CdpConn::connect(&browser_ws).await;
    if let Some(ref mut bconn) = browser_conn {
        let _ = bconn
            .call(
                "Browser.setDownloadBehavior",
                json!({ "behavior": "allow", "downloadPath": dl_dir.to_string_lossy() }),
                Duration::from_secs(2),
                &mut |_| {},
            )
            .await;
    }
    let result = run_cdp_steps(port, target_url, dl_dir).await;
    drop(browser_conn);
    let _ = child.kill().await;
    result
}

async fn eval_js_string(
    conn: &mut CdpConn,
    collector: &mut CdpCollector,
    expression: &str,
) -> Option<String> {
    conn.call(
        "Runtime.evaluate",
        json!({ "expression": expression, "returnByValue": true }),
        Duration::from_secs(3),
        &mut |ev| collector.on_event(ev),
    )
    .await
    .and_then(|v| {
        v.get("result")
            .and_then(|r| r.get("value"))
            .and_then(Value::as_str)
            .map(ToString::to_string)
    })
}

async fn run_cdp_steps(port: u16, target_url: &str, dl_dir: &Path) -> Option<CdpFetchOutcome> {
    let ws_url = resolve_page_ws_url(port).await?;
    let mut conn = CdpConn::connect(&ws_url).await?;
    let mut collector = CdpCollector::default();
    let t3 = Duration::from_secs(3);

    let dl_params = json!({ "behavior": "allow", "downloadPath": dl_dir.to_string_lossy() });
    for cmd in ["Page.setDownloadBehavior", "Browser.setDownloadBehavior"] {
        let _ = conn
            .call(cmd, dl_params.clone(), t3, &mut |ev| collector.on_event(ev))
            .await;
    }
    for domain in ["Network.enable", "Page.enable"] {
        let _ = conn
            .call(domain, json!({}), t3, &mut |ev| collector.on_event(ev))
            .await;
    }
    let _ = conn
        .call(
            "Page.navigate",
            json!({ "url": target_url }),
            Duration::from_secs(5),
            &mut |ev| collector.on_event(ev),
        )
        .await;

    drain_events(&mut conn, &mut collector, Duration::from_millis(4500)).await;

    let html = eval_js_string(
        &mut conn,
        &mut collector,
        "document.documentElement ? document.documentElement.outerHTML : ''",
    )
    .await
    .unwrap_or_default();

    let preview = strip_html_for_preview(&html);
    if detect_verification_gate(&html) {
        return Some(CdpFetchOutcome {
            saved_bytes: None,
            discovered_doc_urls: Vec::new(),
            blocked_by_verification: true,
            rendered_text_preview: preview,
        });
    }

    let mut saved_bytes = fetch_binary_from_cdp(&mut conn, &mut collector).await;
    let mut doc_urls = Vec::new();
    harvest_json_doc_urls(&mut conn, &mut collector, &mut doc_urls).await;

    if saved_bytes.is_none()
        && eval_js_string(&mut conn, &mut collector, SMART_CLICK_DOWNLOAD_JS)
            .await
            .is_some()
    {
        saved_bytes = wait_for_download_or_network(
            &mut conn,
            &mut collector,
            dl_dir,
            Duration::from_millis(4500),
        )
        .await;
        harvest_json_doc_urls(&mut conn, &mut collector, &mut doc_urls).await;
    }

    Some(CdpFetchOutcome {
        saved_bytes,
        discovered_doc_urls: doc_urls,
        blocked_by_verification: false,
        rendered_text_preview: preview,
    })
}
