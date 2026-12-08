use std::net::IpAddr;

use regex::Regex;
use reqwest::Url;

use crate::error::IngestError;

/// 校验公网 HTTPS 链接（强制 HTTPS + 防 SSRF 拒绝内网/回环 IP 与本地域名，用于白名单门户下发的签名文件直链）
pub fn validate_public_https_url(raw_url: &str) -> Result<Url, IngestError> {
    let url = Url::parse(raw_url.trim())
        .map_err(|e| IngestError::UnsafeUrl(format!("invalid url: {e}")))?;

    if url.scheme() != "https" {
        return Err(IngestError::UnsafeUrl(format!(
            "only https is allowed, got `{}`",
            url.scheme()
        )));
    }

    let host = url
        .host_str()
        .ok_or_else(|| IngestError::UnsafeUrl("missing host".to_string()))?
        .to_ascii_lowercase();

    let is_private_ip = host
        .trim_matches(|c| c == '[' || c == ']')
        .parse::<IpAddr>()
        .is_ok();
    if host == "localhost"
        || host
            .rsplit('.')
            .next()
            .is_some_and(|tld| tld == "local" || tld == "internal")
        || is_private_ip
    {
        return Err(IngestError::UnsafeUrl(format!(
            "direct ip or local host is forbidden: `{host}`"
        )));
    }

    Ok(url)
}

/// 校验外链是否允许抓取：强制 HTTPS + 防 SSRF（拒绝 IP/localhost）+ 域名白名单
pub fn validate_download_url(
    raw_url: &str,
    allowed_domains: &[String],
) -> Result<Url, IngestError> {
    let url = validate_public_https_url(raw_url)?;
    let host = url
        .host_str()
        .ok_or_else(|| IngestError::UnsafeUrl("missing host".to_string()))?
        .to_ascii_lowercase();

    let allowed = allowed_domains.iter().any(|domain| {
        let d = domain.trim().trim_start_matches('.').to_ascii_lowercase();
        !d.is_empty() && (host == d || host.ends_with(&format!(".{d}")))
    });

    if !allowed {
        return Err(IngestError::UnsafeUrl(format!(
            "host `{host}` is not in allowed_download_domains"
        )));
    }

    Ok(url)
}

/// 从不可信邮件正文中仅提取通过安全白名单校验的云端发票链接
pub fn extract_whitelisted_links(untrusted_text: &str, allowed_domains: &[String]) -> Vec<String> {
    let Ok(re) = Regex::new(r"https://[A-Za-z0-9\-._~:/?#\[\]@!$&'*+,;=%]+") else {
        return Vec::new();
    };
    let mut links = Vec::new();
    for m in re.find_iter(untrusted_text) {
        let candidate = m.as_str().trim_end_matches(['.', ',', ';', ')', ']']);
        if let Ok(valid) = validate_download_url(candidate, allowed_domains) {
            let s = valid.to_string();
            if !links.contains(&s) {
                links.push(s);
            }
        }
    }
    links
}
