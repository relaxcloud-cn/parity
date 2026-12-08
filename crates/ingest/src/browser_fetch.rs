use std::path::{Path, PathBuf};
use std::time::Duration;

use regex::Regex;
use tokio::process::Command;

use crate::url_guard::{extract_whitelisted_links, validate_download_url};

const BROWSER_TIMEOUT_SECS: u64 = 18;
const MAX_PREVIEW_CHARS: usize = 1500;

/// 无头浏览器渲染 SPA 发票着陆页后的提取结果（绝不尝试绕过验证码/风控）
#[derive(Debug, Clone)]
pub struct BrowserSpaResult {
    pub discovered_links: Vec<String>,
    pub blocked_by_verification: bool,
    pub rendered_text_preview: String,
}

pub(crate) fn find_chromium_binary() -> Option<PathBuf> {
    if let Ok(custom) = std::env::var("INVOICE_BROWSER_BIN") {
        let p = PathBuf::from(custom.trim());
        if p.is_file() {
            return Some(p);
        }
    }
    let candidates = [
        "/usr/bin/chromium",
        "/usr/bin/chromium-browser",
        "/usr/bin/google-chrome",
        "/usr/bin/google-chrome-stable",
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
    ];
    for path in candidates {
        if Path::new(path).is_file() {
            return Some(PathBuf::from(path));
        }
    }
    None
}

/// 检测渲染后的页面是否命中人机验证/验证码/滑块门禁（命中即立即停止，交由人工处理）
#[must_use]
pub fn detect_verification_gate(html: &str) -> bool {
    let lower = html.to_ascii_lowercase();
    let ascii_markers = [
        "captcha",
        "geetest",
        "recaptcha",
        "hcaptcha",
        "turnstile",
        "nc_iconfont",
        "slider-verify",
    ];
    if ascii_markers.iter().any(|m| lower.contains(m)) {
        return true;
    }
    let zh_markers = [
        "人机验证",
        "安全验证",
        "请完成验证",
        "滑动验证",
        "图形验证码",
        "请输入验证码",
    ];
    zh_markers.iter().any(|m| html.contains(m))
}

/// 判断链接是否高度疑似直接文档下载链接（PDF / OFD / 明确下载端点）
#[must_use]
pub fn is_likely_document_link(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    lower.contains(".pdf")
        || lower.contains(".ofd")
        || lower.contains("downloadpdf")
        || lower.contains("downloadofd")
        || lower.contains("downpdf")
        || lower.contains("/download")
}

fn is_invoice_signal_line(line: &str) -> bool {
    let lower = line.to_ascii_lowercase();
    if lower.contains("https://")
        || line.contains('¥')
        || line.contains('￥')
        || lower.contains("cny")
        || lower.contains("usd")
    {
        return true;
    }
    let keywords = [
        "发票",
        "价税合计",
        "金额",
        "税额",
        "销方",
        "销售方",
        "开票",
        "餐饮",
        "下载",
        "提取码",
        "校验码",
        "单号",
        "行程",
        "实付",
        "收据",
    ];
    if keywords.iter().any(|k| line.contains(k)) {
        return true;
    }
    let mut digits = 0usize;
    for ch in line.chars() {
        if ch.is_ascii_digit() {
            digits += 1;
            if digits >= 8 {
                return true;
            }
        } else {
            digits = 0;
        }
    }
    false
}

fn push_bounded_line(
    out: &mut String,
    used_chars: &mut usize,
    line: &str,
    max_chars: usize,
) -> bool {
    let len = line.chars().count();
    let sep = usize::from(!out.is_empty());
    if *used_chars + sep + len <= max_chars {
        if !out.is_empty() {
            out.push('\n');
        }
        out.push_str(line);
        *used_chars += sep + len;
        true
    } else if out.is_empty() {
        let sliced: String = line.chars().take(max_chars).collect();
        out.push_str(&sliced);
        *used_chars = max_chars;
        false
    } else {
        false
    }
}

/// 业务感知截断：优先保留含金额、发票号、下载链接与财务关键词的高信号行，避免被邮件页眉/免责声明挤掉
#[must_use]
pub fn focus_invoice_text(text: &str, max_chars: usize) -> String {
    if text.chars().count() <= max_chars {
        return text.to_string();
    }
    let lines: Vec<&str> = text
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .collect();
    let mut out = String::new();
    let mut used_chars = 0usize;

    for line in &lines {
        if is_invoice_signal_line(line)
            && !push_bounded_line(&mut out, &mut used_chars, line, max_chars)
        {
            break;
        }
    }
    if out.is_empty() {
        for line in &lines {
            if !push_bounded_line(&mut out, &mut used_chars, line, max_chars) {
                break;
            }
        }
    }
    out
}

/// 去除 script/style 与多余 HTML 标签，保留块级换行、`<a href="https://...">` 链接与实体，并按票据信号优先截断
#[must_use]
pub fn strip_html_for_preview(html: &str) -> String {
    let cleaned = Regex::new(r"(?is)<(script|style|noscript)[^>]*>.*?</(script|style|noscript)>")
        .map_or_else(
            |_| html.to_string(),
            |re| re.replace_all(html, "\n").into_owned(),
        );
    let with_links =
        Regex::new(r#"(?is)<a\b[^>]*\bhref\s*=\s*["'](https://[^"'\s<>]+)["'][^>]*>(.*?)</a>"#)
            .map_or_else(
                |_| cleaned.clone(),
                |re| re.replace_all(&cleaned, " $2 ($1) ").into_owned(),
            );
    let with_breaks = Regex::new(r"(?i)</?(p|div|tr|li|br|h[1-6]|section|table)[^>]*>")
        .map_or_else(
            |_| with_links.clone(),
            |re| re.replace_all(&with_links, "\n").into_owned(),
        );
    let no_tags = Regex::new(r"(?s)<[^>]+>").map_or_else(
        |_| with_breaks.clone(),
        |re| re.replace_all(&with_breaks, " ").into_owned(),
    );
    let decoded = no_tags
        .replace("&nbsp;", " ")
        .replace("&amp;", "&")
        .replace("&yen;", "¥")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"");
    let normalized = decoded
        .lines()
        .map(|l| l.split_whitespace().collect::<Vec<_>>().join(" "))
        .filter(|l| !l.is_empty())
        .collect::<Vec<_>>()
        .join("\n");
    focus_invoice_text(&normalized, MAX_PREVIEW_CHARS)
}

/// 使用本机 Chromium 无头模式渲染 SPA 发票页并提取白名单直链与文本摘要
pub async fn render_spa_with_chromium(
    raw_url: &str,
    allowed_domains: &[String],
) -> Option<BrowserSpaResult> {
    let validated = validate_download_url(raw_url, allowed_domains).ok()?;
    let bin = find_chromium_binary()?;

    let mut cmd = Command::new(bin);
    cmd.args([
        "--headless=new",
        "--disable-gpu",
        "--no-sandbox",
        "--disable-extensions",
        "--disable-dev-shm-usage",
        "--virtual-time-budget=8000",
        "--dump-dom",
        validated.as_str(),
    ]);
    cmd.kill_on_drop(true);

    let output = tokio::time::timeout(Duration::from_secs(BROWSER_TIMEOUT_SECS), cmd.output())
        .await
        .ok()?
        .ok()?;

    if !output.status.success() || output.stdout.is_empty() {
        return None;
    }

    let dom = String::from_utf8_lossy(&output.stdout);
    let blocked = detect_verification_gate(&dom);
    let mut links = extract_whitelisted_links(&dom, allowed_domains);
    links.sort_by_key(|u| !is_likely_document_link(u));

    Some(BrowserSpaResult {
        discovered_links: links,
        blocked_by_verification: blocked,
        rendered_text_preview: strip_html_for_preview(&dom),
    })
}
