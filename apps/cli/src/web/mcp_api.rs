use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, post};
use axum::{Json, Router};
use invoice_agent::mcp::discover_mcp_tools;
use serde::{Deserialize, Serialize};
use serde_json::json;
use uuid::Uuid;

use crate::mcp_store::{
    McpPreset, McpServerConfig, McpServerSummary, load_mcp_servers, mcp_servers_path_from,
    recommended_mcp_presets, resolve_mcp_endpoint, save_mcp_servers, summarize_mcp_server,
};
use crate::web::server::ServerState;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpListResponse {
    pub servers: Vec<McpServerSummary>,
    pub presets: Vec<McpPreset>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertMcpServerRequest {
    pub id: Option<String>,
    pub name: String,
    pub preset_id: Option<String>,
    pub url: String,
    pub api_key: Option<String>,
    #[serde(default)]
    pub clear_api_key: bool,
    pub auth_header_name: Option<String>,
    pub enabled: Option<bool>,
    pub description: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpTestResponse {
    pub ok: bool,
    pub tool_count: usize,
    pub tools: Vec<String>,
    pub message: String,
}

fn json_error(status: StatusCode, msg: impl Into<String>) -> Response {
    (status, Json(json!({ "error": msg.into() }))).into_response()
}

pub fn mcp_router() -> Router<ServerState> {
    Router::new()
        .route("/api/mcp/servers", get(get_mcp_servers).put(put_mcp_server))
        .route("/api/mcp/servers/{id}", delete(delete_mcp_server))
        .route("/api/mcp/servers/test", post(post_test_mcp_server))
}

async fn get_mcp_servers(State(state): State<ServerState>) -> Json<McpListResponse> {
    let path = mcp_servers_path_from(&state.config_path);
    let servers = load_mcp_servers(&path)
        .iter()
        .map(summarize_mcp_server)
        .collect();
    Json(McpListResponse {
        servers,
        presets: recommended_mcp_presets(),
    })
}

fn build_updated_config(
    existing: Option<&McpServerConfig>,
    req: &UpsertMcpServerRequest,
) -> McpServerConfig {
    let id = req
        .id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
        .or_else(|| existing.map(|e| e.id.clone()))
        .unwrap_or_else(|| format!("mcp_{}", &Uuid::new_v4().simple().to_string()[..8]));

    let api_key = if req.clear_api_key {
        String::new()
    } else if let Some(k) = req
        .api_key
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        k.to_string()
    } else {
        existing.map_or_else(String::new, |e| e.api_key.clone())
    };

    McpServerConfig {
        id,
        name: req.name.trim().to_string(),
        preset_id: req
            .preset_id
            .clone()
            .or_else(|| existing.and_then(|e| e.preset_id.clone())),
        url: req.url.trim().to_string(),
        api_key,
        auth_header_name: req.auth_header_name.as_deref().map_or_else(
            || existing.map_or_else(String::new, |e| e.auth_header_name.clone()),
            |s| s.trim().to_string(),
        ),
        enabled: req
            .enabled
            .unwrap_or_else(|| existing.is_none_or(|e| e.enabled)),
        description: req.description.as_deref().map_or_else(
            || existing.map_or_else(String::new, |e| e.description.clone()),
            |s| s.trim().to_string(),
        ),
        cached_tools: existing.map_or_else(Vec::new, |e| e.cached_tools.clone()),
    }
}

async fn put_mcp_server(
    State(state): State<ServerState>,
    Json(req): Json<UpsertMcpServerRequest>,
) -> Response {
    if req.name.trim().is_empty() || req.url.trim().is_empty() {
        return json_error(StatusCode::BAD_REQUEST, "请填写 MCP 服务名称与服务地址");
    }
    let path = mcp_servers_path_from(&state.config_path);
    let mut servers = load_mcp_servers(&path);
    let idx = req
        .id
        .as_deref()
        .and_then(|id| servers.iter().position(|s| s.id == id));
    let mut next = build_updated_config(idx.and_then(|i| servers.get(i)), &req);

    let mut warning: Option<String> = None;
    if next.enabled {
        match resolve_mcp_endpoint(&next) {
            Ok(ep) => match discover_mcp_tools(&ep).await {
                Ok(tools) => next.cached_tools = tools,
                Err(err) => warning = Some(err),
            },
            Err(err) => warning = Some(err),
        }
    }

    if let Some(i) = idx {
        servers[i] = next.clone();
    } else {
        servers.push(next.clone());
    }
    if let Err(err) = save_mcp_servers(&path, &servers) {
        return json_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("保存 MCP 配置失败：{err}"),
        );
    }
    state.reload();

    Json(json!({
        "ok": true,
        "server": summarize_mcp_server(&next),
        "servers": servers.iter().map(summarize_mcp_server).collect::<Vec<_>>(),
        "warning": warning,
    }))
    .into_response()
}

async fn delete_mcp_server(State(state): State<ServerState>, Path(id): Path<String>) -> Response {
    let path = mcp_servers_path_from(&state.config_path);
    let mut servers = load_mcp_servers(&path);
    servers.retain(|s| s.id != id);
    if let Err(err) = save_mcp_servers(&path, &servers) {
        return json_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("删除 MCP 配置失败：{err}"),
        );
    }
    state.reload();
    Json(json!({
        "ok": true,
        "servers": servers.iter().map(summarize_mcp_server).collect::<Vec<_>>(),
    }))
    .into_response()
}

async fn post_test_mcp_server(
    State(state): State<ServerState>,
    Json(req): Json<UpsertMcpServerRequest>,
) -> Response {
    let path = mcp_servers_path_from(&state.config_path);
    let mut servers = load_mcp_servers(&path);
    let idx = req
        .id
        .as_deref()
        .and_then(|id| servers.iter().position(|s| s.id == id));
    let candidate = build_updated_config(idx.and_then(|i| servers.get(i)), &req);

    let ep = match resolve_mcp_endpoint(&candidate) {
        Ok(ep) => ep,
        Err(msg) => {
            return Json(McpTestResponse {
                ok: false,
                tool_count: 0,
                tools: Vec::new(),
                message: msg,
            })
            .into_response();
        }
    };

    match discover_mcp_tools(&ep).await {
        Ok(tools) => {
            let names: Vec<String> = tools.iter().map(|t| t.name.clone()).collect();
            let count = names.len();
            if let Some(i) = idx {
                servers[i].cached_tools = tools;
                let _ = save_mcp_servers(&path, &servers);
                state.reload();
            }
            Json(McpTestResponse {
                ok: true,
                tool_count: count,
                tools: names,
                message: format!("连接成功，已发现 {count} 个可用工具"),
            })
            .into_response()
        }
        Err(err) => Json(McpTestResponse {
            ok: false,
            tool_count: 0,
            tools: Vec::new(),
            message: err,
        })
        .into_response(),
    }
}
