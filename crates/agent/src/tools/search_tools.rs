use std::time::Duration;

use async_trait::async_trait;
use serde::Serialize;
use serde_json::{Value, json};

use crate::error::AgentError;
use crate::tool::{AgentTool, ToolContext, ToolOutcome, ToolPermission, ToolSpec};

const SEARCH_USER_AGENT: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) \
    AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct SearchHit {
    pub title: String,
    pub snippet: String,
}

/// 面向报销核验的免 Key 公开地标/企业地址搜索工具（强制脱敏，只查公开 POI 与企业归属）
#[derive(Debug)]
pub struct WebSearchTool {
    client: reqwest::Client,
}

impl Default for WebSearchTool {
    fn default() -> Self {
        Self::new()
    }
}

impl WebSearchTool {
    pub fn new() -> Self {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(8))
            .user_agent(SEARCH_USER_AGENT)
            .build()
            .unwrap_or_default();
        Self { client }
    }

    pub async fn search(
        &self,
        raw_query: &str,
        max_results: usize,
    ) -> Result<Vec<SearchHit>, String> {
        let clean = sanitize_search_query(raw_query).ok_or_else(|| {
            "搜索词为空或包含敏感数字，请仅传入公开地标、写字楼或企业简称".to_string()
        })?;
        let limit = max_results.clamp(1, 6);

        let primary = self.search_so360(&clean, limit).await;
        if let Ok(hits) = primary
            && !hits.is_empty()
        {
            return Ok(hits);
        }

        self.search_bing_rss(&clean, limit).await
    }

    async fn search_so360(&self, query: &str, limit: usize) -> Result<Vec<SearchHit>, String> {
        let resp = self
            .client
            .get("https://www.so.com/s")
            .query(&[("q", query)])
            .header("Accept-Language", "zh-CN,zh;q=0.9")
            .send()
            .await
            .map_err(|e| format!("360 搜索请求失败: {e}"))?;
        let html = resp
            .text()
            .await
            .map_err(|e| format!("读取搜索响应失败: {e}"))?;
        Ok(parse_so360_html(&html, limit))
    }

    async fn search_bing_rss(&self, query: &str, limit: usize) -> Result<Vec<SearchHit>, String> {
        let resp = self
            .client
            .get("https://cn.bing.com/search")
            .query(&[("q", query), ("format", "rss")])
            .header("Accept-Language", "zh-CN,zh;q=0.9")
            .send()
            .await
            .map_err(|e| format!("必应搜索请求失败: {e}"))?;
        let xml = resp
            .text()
            .await
            .map_err(|e| format!("读取必应响应失败: {e}"))?;
        Ok(parse_bing_rss(&xml, limit))
    }
}

/// 强制脱敏：过滤发票号、手机号、税号、金额等敏感片段，仅保留公开地标/企业名称
pub fn sanitize_search_query(raw: &str) -> Option<String> {
    let mut kept = Vec::new();
    for token in raw.split_whitespace() {
        let trimmed = token.trim_matches(|c: char| "¥￥$,，。;；()（）[]【】".contains(c));
        if trimmed.is_empty() {
            continue;
        }
        // 拦截 8 位及以上连续数字（发票号、订单号、手机号、身份证号）
        let max_digit_run = longest_digit_run(trimmed);
        if max_digit_run >= 8 {
            continue;
        }
        // 拦截统一社会信用代码/税号（15-20 位纯大写字母+数字）
        let len = trimmed.len();
        if (15..=20).contains(&len)
            && trimmed
                .bytes()
                .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())
        {
            continue;
        }
        // 拦截纯金额词（如 128.50元）
        if is_currency_token(trimmed) {
            continue;
        }
        kept.push(trimmed);
    }

    let joined: String = kept.join(" ").chars().take(60).collect();
    let final_q = joined.trim().to_string();
    if final_q.chars().count() < 2 {
        None
    } else {
        Some(final_q)
    }
}

fn longest_digit_run(s: &str) -> usize {
    let mut best = 0usize;
    let mut cur = 0usize;
    for ch in s.chars() {
        if ch.is_ascii_digit() {
            cur += 1;
            best = best.max(cur);
        } else {
            cur = 0;
        }
    }
    best
}

fn is_currency_token(s: &str) -> bool {
    let stripped = s
        .trim_start_matches(['¥', '￥', '$'])
        .trim_end_matches(['元', '块']);
    !stripped.is_empty()
        && stripped
            .chars()
            .all(|c| c.is_ascii_digit() || c == '.' || c == ',')
        && stripped.chars().any(|c| c.is_ascii_digit())
}

fn decode_entities(s: &str) -> String {
    s.replace("&nbsp;", " ")
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&#x27;", "'")
}

fn strip_html_tags(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut in_tag = false;
    for ch in input.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => in_tag = false,
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    let decoded = decode_entities(&out);
    decoded.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn extract_tag_inner<'a>(haystack: &'a str, open_prefix: &str, close_tag: &str) -> Option<&'a str> {
    let start = haystack.find(open_prefix)?;
    let after_open = &haystack[start..];
    let gt = after_open.find('>')?;
    let body = &after_open[gt + 1..];
    let end = body.find(close_tag)?;
    Some(&body[..end])
}

pub fn parse_so360_html(html: &str, limit: usize) -> Vec<SearchHit> {
    let mut hits = Vec::new();
    let mut rest = html;
    let marker = "class=\"res-list\"";

    while let Some(pos) = rest.find(marker) {
        rest = &rest[pos + marker.len()..];
        let chunk = match rest.find("</li>") {
            Some(end) => &rest[..end],
            None => break,
        };
        let title = extract_tag_inner(chunk, "<h3", "</h3>")
            .map(strip_html_tags)
            .unwrap_or_default();
        if title.is_empty() || title.contains("其他人还搜了") {
            continue;
        }
        let snippet = extract_tag_inner(chunk, "class=\"res-desc", "</p>")
            .or_else(|| extract_tag_inner(chunk, "class=\"res-rich", "</div>"))
            .or_else(|| extract_tag_inner(chunk, "<p", "</p>"))
            .map(strip_html_tags)
            .unwrap_or_default();
        let truncated_snippet: String = snippet.chars().take(200).collect();
        hits.push(SearchHit {
            title: title.chars().take(120).collect(),
            snippet: truncated_snippet,
        });
        if hits.len() >= limit {
            break;
        }
    }
    hits
}

pub fn parse_bing_rss(xml: &str, limit: usize) -> Vec<SearchHit> {
    let mut hits = Vec::new();
    let mut rest = xml;
    while let Some(pos) = rest.find("<item>") {
        rest = &rest[pos + 6..];
        let chunk = match rest.find("</item>") {
            Some(end) => &rest[..end],
            None => break,
        };
        let title = extract_tag_inner(chunk, "<title", "</title>")
            .map(strip_html_tags)
            .unwrap_or_default();
        let desc = extract_tag_inner(chunk, "<description", "</description>")
            .map(strip_html_tags)
            .unwrap_or_default();
        if !title.is_empty() {
            hits.push(SearchHit {
                title: title.chars().take(120).collect(),
                snippet: desc.chars().take(200).collect(),
            });
        }
        if hits.len() >= limit {
            break;
        }
    }
    hits
}

#[async_trait]
impl AgentTool for WebSearchTool {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: "web_search".to_string(),
            description: "免 Key 公开网页搜索，仅用于查询陌生写字楼、产业园、企业大厦、餐厅/酒店的所在城市与所属企业，辅助区分异地出差与本地日常消费。严禁传入发票号、税号、金额、人名等敏感信息。".to_string(),
            parameters_schema: json!({
                "type": "object",
                "properties": {
                    "query": {
                        "type": "string",
                        "description": "公开地标、写字楼或企业简称查询词（如 '张江高科技园区 地址' 或 '某某大厦 所在城市 企业'）"
                    },
                    "max_results": {
                        "type": "integer",
                        "description": "返回条数上限（默认 4，最大 6）"
                    }
                },
                "required": ["query"]
            }),
            permission: ToolPermission::ExternalRead,
        }
    }

    async fn execute(
        &self,
        _tool_call_id: &str,
        args: Value,
        _ctx: &ToolContext,
    ) -> Result<ToolOutcome, AgentError> {
        let query =
            args.get("query")
                .and_then(Value::as_str)
                .ok_or_else(|| AgentError::ToolExecution {
                    tool: "web_search".to_string(),
                    message: "missing query".to_string(),
                })?;
        let max_results = args
            .get("max_results")
            .and_then(Value::as_u64)
            .and_then(|v| usize::try_from(v).ok())
            .unwrap_or(4);

        let sanitized = sanitize_search_query(query);
        match self.search(query, max_results).await {
            Ok(hits) => Ok(ToolOutcome::Completed(json!({
                "query": sanitized.unwrap_or_default(),
                "count": hits.len(),
                "results": hits,
            }))),
            Err(err) => Ok(ToolOutcome::Completed(json!({
                "query": sanitized.unwrap_or_default(),
                "count": 0,
                "results": [],
                "error": err,
            }))),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitizer_strips_sensitive_ids_and_amounts() {
        let q = sanitize_search_query(
            "91110108MA01ABCD12 24112000001234567890 张江高科技园区 ¥128.50 地址",
        );
        assert_eq!(q.as_deref(), Some("张江高科技园区 地址"));
    }

    #[test]
    fn parse_so360_extracts_title_and_snippet() {
        let html = r#"
        <ul>
          <li class="res-list">
            <h3><a href="https://example.com">某某科技大厦 - 地图</a></h3>
            <p class="res-desc">2025年1月1日&nbsp;-&nbsp;位于某市高新区科技路1号。</p>
          </li>
        </ul>"#;
        let hits = parse_so360_html(html, 4);
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].title, "某某科技大厦 - 地图");
        assert!(hits[0].snippet.contains("科技路1号"));
    }
}
