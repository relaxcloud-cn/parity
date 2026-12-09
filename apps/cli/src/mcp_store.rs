use std::path::{Path, PathBuf};

use invoice_agent::mcp::{McpDiscoveredServer, McpEndpoint, McpRemoteTool};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpServerConfig {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub preset_id: Option<String>,
    pub url: String,
    #[serde(default)]
    pub api_key: String,
    #[serde(default)]
    pub auth_header_name: String,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub cached_tools: Vec<McpRemoteTool>,
}

const fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpServerSummary {
    pub id: String,
    pub name: String,
    pub preset_id: Option<String>,
    pub url: String,
    pub has_api_key: bool,
    pub api_key_masked: String,
    pub auth_header_name: String,
    pub enabled: bool,
    pub description: String,
    pub tool_count: usize,
    pub tool_names: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpPreset {
    pub id: &'static str,
    pub name: &'static str,
    pub category: &'static str,
    pub description: &'static str,
    pub url_template: &'static str,
    pub requires_api_key: bool,
    pub api_key_placeholder: &'static str,
    pub auth_header_name: &'static str,
    pub docs_url: &'static str,
}

#[must_use]
pub fn recommended_mcp_presets() -> Vec<McpPreset> {
    vec![
        McpPreset {
            id: "amap",
            name: "高德地图",
            category: "地理定位",
            description: "查询公司、餐厅与酒店 POI 地址，测算打车起终点与公司/机场/客户现场距离，精准区分工作餐、加班打车与差旅。",
            url_template: "https://mcp.amap.com/mcp?key={{api_key}}",
            requires_api_key: true,
            api_key_placeholder: "填入高德开放平台 Web 服务 Key",
            auth_header_name: "",
            docs_url: "https://console.amap.com/dev/key/app",
        },
        McpPreset {
            id: "baidu-map",
            name: "百度地图",
            category: "地理定位",
            description: "国内主流地理编码与地点检索服务，辅助识别发票商户城市归属与距办公地距离。",
            url_template: "https://mcp.map.baidu.com/mcp?ak={{api_key}}",
            requires_api_key: true,
            api_key_placeholder: "填入百度地图开放平台 AK",
            auth_header_name: "",
            docs_url: "https://lbsyun.baidu.com/apiconsole/key",
        },
        McpPreset {
            id: "calendar-kb",
            name: "日历 / 企业知识库",
            category: "日程与上下文",
            description: "接入飞书/钉钉日历、Notion 或企业项目台账 MCP，按消费日期自动补齐出差与招待事由。",
            url_template: "",
            requires_api_key: false,
            api_key_placeholder: "可选 Bearer Token",
            auth_header_name: "Authorization",
            docs_url: "",
        },
    ]
}

#[must_use]
pub fn mcp_servers_path_from(config_path: &Path) -> PathBuf {
    let base = config_path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    base.join("data/mcp_servers.json")
}

#[must_use]
pub fn load_mcp_servers(path: &Path) -> Vec<McpServerConfig> {
    let Ok(raw) = std::fs::read_to_string(path) else {
        return Vec::new();
    };
    serde_json::from_str::<Vec<McpServerConfig>>(&raw).unwrap_or_default()
}

pub fn save_mcp_servers(path: &Path, servers: &[McpServerConfig]) -> anyhow::Result<()> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let body = serde_json::to_string_pretty(servers)?;
    std::fs::write(path, body)?;
    Ok(())
}

fn mask_secret(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    let chars: Vec<char> = trimmed.chars().collect();
    if chars.len() <= 6 {
        return "••••••".to_string();
    }
    let head: String = chars.iter().take(3).collect();
    let tail: String = chars.iter().skip(chars.len() - 4).collect();
    format!("{head}••••{tail}")
}

#[must_use]
pub fn summarize_mcp_server(cfg: &McpServerConfig) -> McpServerSummary {
    McpServerSummary {
        id: cfg.id.clone(),
        name: cfg.name.clone(),
        preset_id: cfg.preset_id.clone(),
        url: cfg.url.clone(),
        has_api_key: !cfg.api_key.trim().is_empty(),
        api_key_masked: mask_secret(&cfg.api_key),
        auth_header_name: cfg.auth_header_name.clone(),
        enabled: cfg.enabled,
        description: cfg.description.clone(),
        tool_count: cfg.cached_tools.len(),
        tool_names: cfg.cached_tools.iter().map(|t| t.name.clone()).collect(),
    }
}

/// 将配置解析为实际可连接的 `McpEndpoint`（替换 `{{api_key}}` 或填充鉴权头）
pub fn resolve_mcp_endpoint(cfg: &McpServerConfig) -> Result<McpEndpoint, String> {
    let raw_url = cfg.url.trim();
    if !raw_url.starts_with("https://") && !raw_url.starts_with("http://") {
        return Err("MCP 服务地址必须以 https:// 或 http:// 开头".to_string());
    }
    let key = cfg.api_key.trim();
    let resolved_url = if raw_url.contains("{{api_key}}") {
        if key.is_empty() {
            return Err("该 MCP 模板需要填写 API Key".to_string());
        }
        raw_url.replace("{{api_key}}", key)
    } else {
        raw_url.to_string()
    };

    let (auth_header_name, auth_header_value) =
        if !cfg.auth_header_name.trim().is_empty() && !key.is_empty() {
            let h_name = cfg.auth_header_name.trim().to_string();
            let h_val = if h_name.eq_ignore_ascii_case("authorization")
                && !key.to_ascii_lowercase().starts_with("bearer ")
            {
                format!("Bearer {key}")
            } else {
                key.to_string()
            };
            (Some(h_name), Some(h_val))
        } else {
            (None, None)
        };

    let server_id = if cfg.id.trim().is_empty() {
        format!("mcp_{}", &Uuid::new_v4().simple().to_string()[..8])
    } else {
        cfg.id.clone()
    };

    Ok(McpEndpoint {
        server_id,
        server_name: cfg.name.clone(),
        resolved_url,
        auth_header_name,
        auth_header_value,
    })
}

/// 从本地持久化缓存快速构造已启用的 MCP 工具集（零启动网络延迟）
#[must_use]
pub fn load_discovered_mcp_servers(config_path: &Path) -> Vec<McpDiscoveredServer> {
    let path = mcp_servers_path_from(config_path);
    load_mcp_servers(&path)
        .into_iter()
        .filter(|s| s.enabled && !s.cached_tools.is_empty())
        .filter_map(|s| {
            let endpoint = resolve_mcp_endpoint(&s).ok()?;
            Some(McpDiscoveredServer {
                endpoint,
                tools: s.cached_tools,
            })
        })
        .collect()
}
