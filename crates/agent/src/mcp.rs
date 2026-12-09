use std::sync::Arc;
use std::time::Duration;

use async_trait::async_trait;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::error::AgentError;
use crate::tool::{AgentTool, ToolContext, ToolOutcome, ToolPermission, ToolRegistry, ToolSpec};

const MCP_PROTOCOL_VERSION: &str = "2025-03-26";
const MAX_MCP_TOOL_NAME_LEN: usize = 64;

/// 远程 Streamable HTTP MCP 服务器连接配置
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct McpEndpoint {
    pub server_id: String,
    pub server_name: String,
    pub resolved_url: String,
    pub auth_header_name: Option<String>,
    pub auth_header_value: Option<String>,
}

/// 远端 MCP 暴露的工具描述
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct McpRemoteTool {
    pub name: String,
    pub description: String,
    pub input_schema: Value,
}

/// 单个 MCP 服务器发现的缓存快照（用于 0 延迟注入 Agent `ToolRegistry`）
#[derive(Debug, Clone)]
pub struct McpDiscoveredServer {
    pub endpoint: McpEndpoint,
    pub tools: Vec<McpRemoteTool>,
}

fn sanitize_ident(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for ch in raw.chars() {
        if ch.is_ascii_alphanumeric() || ch == '_' || ch == '-' {
            out.push(ch);
        } else {
            out.push('_');
        }
    }
    out.trim_matches('_').to_string()
}

/// 构造符合主流模型函数名规范（`[a-zA-Z0-9_-]`, ≤64 字符）的 MCP 工具名
#[must_use]
pub fn format_mcp_tool_name(server_id: &str, tool_name: &str) -> String {
    let sid = sanitize_ident(server_id);
    let tid = sanitize_ident(tool_name);
    let full = format!("mcp__{sid}__{tid}");
    if full.len() <= MAX_MCP_TOOL_NAME_LEN {
        full
    } else {
        full.chars().take(MAX_MCP_TOOL_NAME_LEN).collect()
    }
}

/// 解析 Streamable HTTP MCP 响应体（兼容纯 JSON 与 `text/event-stream` SSE 两种返回）
pub fn parse_mcp_jsonrpc_body(content_type: &str, body: &str) -> Result<Value, String> {
    let trimmed = body.trim();
    if trimmed.is_empty() {
        return Err("MCP 服务返回空响应".to_string());
    }
    let is_sse = content_type.to_ascii_lowercase().contains("event-stream")
        || trimmed.starts_with("event:")
        || trimmed.starts_with("data:");
    if is_sse {
        let mut last_json: Option<Value> = None;
        for line in trimmed.lines() {
            if let Some(rest) = line.strip_prefix("data:") {
                let data = rest.trim();
                if data.is_empty() || data == "[DONE]" {
                    continue;
                }
                if let Ok(parsed) = serde_json::from_str::<Value>(data) {
                    if parsed.get("result").is_some() || parsed.get("error").is_some() {
                        return Ok(parsed);
                    }
                    last_json = Some(parsed);
                }
            }
        }
        return last_json.ok_or_else(|| "无法解析 MCP SSE 响应内容".to_string());
    }
    serde_json::from_str::<Value>(trimmed).map_err(|e| format!("MCP 响应不是有效 JSON：{e}"))
}

async fn post_mcp_rpc(
    client: &Client,
    endpoint: &McpEndpoint,
    session_id: Option<&str>,
    payload: &Value,
) -> Result<(Value, Option<String>), String> {
    let mut req = client
        .post(&endpoint.resolved_url)
        .header("Accept", "application/json, text/event-stream")
        .header("Content-Type", "application/json")
        .header("MCP-Protocol-Version", MCP_PROTOCOL_VERSION);

    if let Some(sid) = session_id {
        req = req.header("Mcp-Session-Id", sid);
    }
    if let (Some(h_name), Some(h_val)) = (
        endpoint.auth_header_name.as_deref(),
        endpoint.auth_header_value.as_deref(),
    ) && !h_name.trim().is_empty()
        && !h_val.trim().is_empty()
    {
        req = req.header(h_name.trim(), h_val.trim());
    }

    let resp = req
        .json(payload)
        .send()
        .await
        .map_err(|e| format!("连接 MCP 服务失败：{e}"))?;

    let status = resp.status();
    let next_sid = resp
        .headers()
        .get("mcp-session-id")
        .and_then(|v| v.to_str().ok())
        .map(ToString::to_string);
    let content_type = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("application/json")
        .to_string();
    let text = resp
        .text()
        .await
        .map_err(|e| format!("读取 MCP 响应失败：{e}"))?;

    if !status.is_success() {
        let snippet: String = text.chars().take(180).collect();
        return Err(format!("MCP HTTP {status}：{snippet}"));
    }
    if text.trim().is_empty() {
        return Ok((json!({}), next_sid));
    }
    let parsed = parse_mcp_jsonrpc_body(&content_type, &text)?;
    if let Some(err) = parsed.get("error") {
        let msg = err
            .get("message")
            .and_then(Value::as_str)
            .unwrap_or("MCP 返回未知错误");
        return Err(format!("MCP 错误：{msg}"));
    }
    Ok((parsed, next_sid))
}

async fn init_mcp_session(
    client: &Client,
    endpoint: &McpEndpoint,
) -> Result<Option<String>, String> {
    let init_req = json!({
        "jsonrpc": "2.0",
        "id": 1,
        "method": "initialize",
        "params": {
            "protocolVersion": MCP_PROTOCOL_VERSION,
            "capabilities": {},
            "clientInfo": { "name": "invoice-agent", "version": "0.1.0" }
        }
    });
    let (_, session_id) = post_mcp_rpc(client, endpoint, None, &init_req).await?;
    let notif = json!({
        "jsonrpc": "2.0",
        "method": "notifications/initialized",
        "params": {}
    });
    let _ = post_mcp_rpc(client, endpoint, session_id.as_deref(), &notif).await;
    Ok(session_id)
}

/// 连接远程 Streamable HTTP MCP 并拉取 `tools/list`
pub async fn discover_mcp_tools(endpoint: &McpEndpoint) -> Result<Vec<McpRemoteTool>, String> {
    let client = Client::builder()
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|e| format!("初始化 HTTP 客户端失败：{e}"))?;

    let session_id = init_mcp_session(&client, endpoint).await?;
    let list_req = json!({
        "jsonrpc": "2.0",
        "id": 2,
        "method": "tools/list",
        "params": {}
    });
    let (resp, _) = post_mcp_rpc(&client, endpoint, session_id.as_deref(), &list_req).await?;
    let raw_tools = resp
        .get("result")
        .and_then(|r| r.get("tools"))
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();

    let mut out = Vec::new();
    for item in raw_tools {
        let Some(name) = item.get("name").and_then(Value::as_str) else {
            continue;
        };
        let description = item
            .get("description")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        let input_schema = item
            .get("inputSchema")
            .cloned()
            .unwrap_or_else(|| json!({ "type": "object", "properties": {} }));
        out.push(McpRemoteTool {
            name: name.to_string(),
            description,
            input_schema,
        });
    }
    Ok(out)
}

struct McpToolAdapter {
    endpoint: McpEndpoint,
    remote_name: String,
    spec: ToolSpec,
}

#[async_trait]
impl AgentTool for McpToolAdapter {
    fn spec(&self) -> ToolSpec {
        self.spec.clone()
    }

    async fn execute(
        &self,
        _tool_call_id: &str,
        args: Value,
        _ctx: &ToolContext,
    ) -> Result<ToolOutcome, AgentError> {
        let tool_name = self.spec.name.clone();
        let client = Client::builder()
            .timeout(Duration::from_secs(15))
            .build()
            .map_err(|e| AgentError::ToolExecution {
                tool: tool_name.clone(),
                message: format!("HTTP client error: {e}"),
            })?;

        let session_id = init_mcp_session(&client, &self.endpoint)
            .await
            .map_err(|message| AgentError::ToolExecution {
                tool: tool_name.clone(),
                message,
            })?;
        let call_req = json!({
            "jsonrpc": "2.0",
            "id": 3,
            "method": "tools/call",
            "params": {
                "name": self.remote_name,
                "arguments": if args.is_object() { args } else { json!({}) }
            }
        });
        let (resp, _) = post_mcp_rpc(&client, &self.endpoint, session_id.as_deref(), &call_req)
            .await
            .map_err(|message| AgentError::ToolExecution {
                tool: tool_name,
                message,
            })?;
        let result = resp.get("result").cloned().unwrap_or(resp);
        Ok(ToolOutcome::Completed(result))
    }
}

/// 将已发现的 MCP 工具批量注册到 `ToolRegistry`（权限锁定为 `ExternalRead`）
pub fn register_discovered_mcp_tools(
    discovered: &[McpDiscoveredServer],
    registry: &mut ToolRegistry,
) {
    for server in discovered {
        for tool in &server.tools {
            let namespaced = format_mcp_tool_name(&server.endpoint.server_id, &tool.name);
            let desc = if tool.description.trim().is_empty() {
                format!("[MCP:{}] {}", server.endpoint.server_name, tool.name)
            } else {
                format!("[MCP:{}] {}", server.endpoint.server_name, tool.description)
            };
            let adapter = McpToolAdapter {
                endpoint: server.endpoint.clone(),
                remote_name: tool.name.clone(),
                spec: ToolSpec {
                    name: namespaced,
                    description: desc,
                    parameters_schema: tool.input_schema.clone(),
                    permission: ToolPermission::ExternalRead,
                },
            };
            registry.register(Arc::new(adapter));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_plain_json_and_sse_mcp_responses() {
        let json_body = r#"{"jsonrpc":"2.0","id":2,"result":{"tools":[{"name":"maps_geo"}]}}"#;
        let parsed_json = parse_mcp_jsonrpc_body("application/json", json_body);
        assert!(parsed_json.is_ok());

        let sse_body =
            "event: message\ndata: {\"jsonrpc\":\"2.0\",\"id\":2,\"result\":{\"tools\":[]}}\n\n";
        let parsed_sse = parse_mcp_jsonrpc_body("text/event-stream", sse_body);
        assert!(parsed_sse.is_ok());
    }

    #[test]
    fn formats_mcp_tool_name_within_64_chars() {
        let name = format_mcp_tool_name("amap-official", "maps_text_search");
        assert_eq!(name, "mcp__amap-official__maps_text_search");
        let long = format_mcp_tool_name("server", &"a".repeat(100));
        assert_eq!(long.len(), 64);
    }
}
