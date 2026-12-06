use std::path::PathBuf;
use std::time::Duration;

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::feishu_cli::env_or_dotenv;
use crate::web::server::ServerState;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveredModelDto {
    pub id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub owned_by: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveredGatewayDto {
    pub id: String,
    pub name: String,
    pub api_base: String,
    pub default_api_key: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    pub models: Vec<DiscoveredModelDto>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LlmDiscoverResponse {
    pub gateways: Vec<DiscoveredGatewayDto>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FetchModelsRequest {
    pub api_base: String,
    #[serde(default)]
    pub api_key: Option<String>,
}

#[derive(Debug, Deserialize)]
struct MagpieGatewayFile {
    addr: Option<String>,
    version: Option<String>,
}

#[derive(Debug, Deserialize)]
struct OpenAiModelsPayload {
    #[serde(default)]
    data: Vec<OpenAiModelEntry>,
}

#[derive(Debug, Deserialize)]
struct OpenAiModelEntry {
    id: String,
    #[serde(default)]
    owned_by: Option<String>,
}

fn parse_port_from_addr(addr: &str) -> Option<u16> {
    let trimmed = addr.trim();
    let (_, port_str) = trimmed.rsplit_once(':')?;
    port_str.parse::<u16>().ok()
}

fn read_magpie_gateway_config() -> Option<(u16, Option<String>)> {
    let base = std::env::var_os("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".config")))?;
    let path = base.join("magpie").join("gateway.json");
    let content = std::fs::read_to_string(path).ok()?;
    let parsed: MagpieGatewayFile = serde_json::from_str(&content).ok()?;
    let port = parsed.addr.as_deref().and_then(parse_port_from_addr)?;
    Some((port, parsed.version))
}

fn build_probe_client(timeout_ms: u64) -> Option<reqwest::Client> {
    reqwest::Client::builder()
        .timeout(Duration::from_millis(timeout_ms))
        .no_proxy()
        .build()
        .ok()
}

async fn fetch_models_list(
    client: &reqwest::Client,
    api_base: &str,
    api_key: Option<&str>,
) -> Result<Vec<DiscoveredModelDto>, String> {
    let url = format!("{}/models", api_base.trim_end_matches('/'));
    let mut req = client.get(&url);
    if let Some(key) = api_key.map(str::trim).filter(|k| !k.is_empty()) {
        req = req.bearer_auth(key);
    }
    let resp = req
        .send()
        .await
        .map_err(|e| format!("无法连接模型服务：{e}"))?;
    if !resp.status().is_success() {
        return Err(format!("模型服务返回状态码 {}", resp.status()));
    }
    let payload: OpenAiModelsPayload = resp
        .json()
        .await
        .map_err(|e| format!("解析模型列表失败：{e}"))?;
    let mut models: Vec<DiscoveredModelDto> = payload
        .data
        .into_iter()
        .filter(|m| !m.id.trim().is_empty())
        .map(|m| DiscoveredModelDto {
            id: m.id,
            owned_by: m.owned_by,
        })
        .collect();
    models.sort_by(|a, b| a.id.cmp(&b.id));
    models.dedup_by(|a, b| a.id == b.id);
    Ok(models)
}

async fn probe_local_gateway(
    client: &reqwest::Client,
    id: &str,
    name: &str,
    api_base: String,
    default_api_key: &str,
    version: Option<String>,
) -> Option<DiscoveredGatewayDto> {
    let models = fetch_models_list(client, &api_base, None).await.ok()?;
    if models.is_empty() {
        return None;
    }
    Some(DiscoveredGatewayDto {
        id: id.to_string(),
        name: name.to_string(),
        api_base,
        default_api_key: default_api_key.to_string(),
        version,
        models,
    })
}

pub async fn get_llm_discover() -> Json<LlmDiscoverResponse> {
    let Some(client) = build_probe_client(1200) else {
        return Json(LlmDiscoverResponse {
            gateways: Vec::new(),
        });
    };

    let (magpie_port, magpie_ver) = read_magpie_gateway_config().unwrap_or((3425, None));
    let magpie_base = format!("http://127.0.0.1:{magpie_port}/v1");

    let (magpie, ollama, lmstudio) = tokio::join!(
        probe_local_gateway(
            &client,
            "magpie",
            "Magpie 本地网关",
            magpie_base,
            "magpie-local",
            magpie_ver,
        ),
        probe_local_gateway(
            &client,
            "ollama",
            "Ollama 本地服务",
            "http://127.0.0.1:11434/v1".to_string(),
            "ollama-local",
            None,
        ),
        probe_local_gateway(
            &client,
            "lmstudio",
            "LM Studio 本地服务",
            "http://127.0.0.1:1234/v1".to_string(),
            "lm-studio",
            None,
        ),
    );

    let gateways = [magpie, ollama, lmstudio].into_iter().flatten().collect();
    Json(LlmDiscoverResponse { gateways })
}

pub async fn post_llm_models(
    State(state): State<ServerState>,
    Json(req): Json<FetchModelsRequest>,
) -> Response {
    let base = req.api_base.trim();
    if base.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "请先填写引擎服务地址" })),
        )
            .into_response();
    }
    let effective_key = req
        .api_key
        .as_deref()
        .map(str::trim)
        .filter(|k| !k.is_empty())
        .map(str::to_string)
        .or_else(|| {
            state
                .dotenv
                .read()
                .ok()
                .and_then(|d| env_or_dotenv(&d, "OPENAI_API_KEY"))
        });

    let Ok(client) = reqwest::Client::builder()
        .timeout(Duration::from_secs(6))
        .build()
    else {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": "初始化网络客户端失败" })),
        )
            .into_response();
    };

    let is_local = base.contains("127.0.0.1") || base.contains("localhost");
    let primary = fetch_models_list(&client, base, effective_key.as_deref()).await;
    let resolved = if is_local {
        let anon = fetch_models_list(&client, base, None).await;
        match (primary, anon) {
            (Ok(a), Ok(b)) => Ok(if b.len() > a.len() { b } else { a }),
            (Ok(a), Err(_)) => Ok(a),
            (Err(_), Ok(b)) => Ok(b),
            (Err(e), Err(_)) => Err(e),
        }
    } else {
        primary
    };

    match resolved {
        Ok(models) => Json(json!({ "models": models })).into_response(),
        Err(err) => (StatusCode::BAD_GATEWAY, Json(json!({ "error": err }))).into_response(),
    }
}

#[cfg(test)]
mod tests {
    use super::parse_port_from_addr;

    #[test]
    fn parse_port_from_addr_handles_ipv6_ipv4_and_invalid() {
        assert_eq!(parse_port_from_addr("[::]:3425"), Some(3425));
        assert_eq!(parse_port_from_addr("127.0.0.1:3425"), Some(3425));
        assert_eq!(parse_port_from_addr("0.0.0.0:8080"), Some(8080));
        assert_eq!(parse_port_from_addr("invalid"), None);
    }
}
