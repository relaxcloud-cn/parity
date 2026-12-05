use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;

use anyhow::Context;
use chrono::Utc;
use invoice_connector_feishu::approval::FeishuApprovalProvider;
use invoice_connector_feishu::auth::{FeishuAuth, FeishuCredentials, OAuthToken};
use invoice_connector_feishu::mail::FeishuMailSource;
use invoice_core::model::{AppConfig, ApprovalProvider, InvoiceSource};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

const FEISHU_OAUTH_SCOPES: &str = "offline_access mail:user_mailbox.folder:read \
    mail:user_mailbox.message:readonly mail:user_mailbox.message.body:read \
    approval:approval:read approval:instance:read approval:instance:write";

/// 零 `unsafe` 读取本地 `.env` 文件为键值表
pub fn load_dotenv_map(path: &Path) -> HashMap<String, String> {
    let mut map = HashMap::new();
    let Ok(raw) = std::fs::read_to_string(path) else {
        return map;
    };
    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        if let Some((k, v)) = trimmed.split_once('=') {
            let key = k.trim();
            let val = v.trim().trim_matches('"').trim_matches('\'');
            if !key.is_empty() && !val.is_empty() {
                map.insert(key.to_string(), val.to_string());
            }
        }
    }
    map
}

/// 优先读进程环境变量，缺失时回退到本地 `.env`
pub fn env_or_dotenv(dotenv: &HashMap<String, String>, key: &str) -> Option<String> {
    std::env::var(key)
        .ok()
        .filter(|s| !s.trim().is_empty())
        .or_else(|| dotenv.get(key).cloned().filter(|s| !s.trim().is_empty()))
}

fn load_creds(dotenv: &HashMap<String, String>) -> Option<FeishuCredentials> {
    let app_id = env_or_dotenv(dotenv, "FEISHU_APP_ID")?;
    let app_secret = env_or_dotenv(dotenv, "FEISHU_APP_SECRET")?;
    Some(FeishuCredentials::new(app_id, app_secret))
}

fn extract_query_param(request_line: &str, key: &str) -> Option<String> {
    let path = request_line.split_whitespace().nth(1)?;
    let query = path.split_once('?')?.1;
    for pair in query.split('&') {
        if let Some((k, v)) = pair.split_once('=')
            && k == key
        {
            return Some(v.to_string());
        }
    }
    None
}

/// 纯 Rust 飞书 OAuth 登录：本地起临时回调服务接收 `code`，换取并落盘 `OAuthToken`
pub async fn run_feishu_login(
    dotenv: &HashMap<String, String>,
    token_path: &Path,
    port: u16,
) -> anyhow::Result<()> {
    let creds =
        load_creds(dotenv).context("请先在本地 .env 中填写 FEISHU_APP_ID 和 FEISHU_APP_SECRET")?;
    let auth = FeishuAuth::new(creds, None);
    let redirect_uri = format!("http://127.0.0.1:{port}/callback");
    let url = auth.build_authorize_url(&redirect_uri, "invoice_agent_oauth", FEISHU_OAUTH_SCOPES);

    println!("请在浏览器打开以下链接完成飞书授权：\n\n  {url}\n");
    println!("正在监听 {redirect_uri} 等待回调...");

    let listener = TcpListener::bind(("127.0.0.1", port)).await?;
    let (mut stream, _) = listener.accept().await?;
    let mut buf = [0_u8; 4096];
    let n = stream.read(&mut buf).await?;
    let req = String::from_utf8_lossy(&buf[..n]);
    let first_line = req.lines().next().unwrap_or("");
    let code = extract_query_param(first_line, "code").context("回调请求中未找到授权 code 参数")?;

    let token = auth.exchange_code(&code, &redirect_uri, Utc::now()).await?;
    if let Some(parent) = token_path.parent()
        && !parent.as_os_str().is_empty()
    {
        std::fs::create_dir_all(parent)?;
    }
    std::fs::write(token_path, serde_json::to_string_pretty(&token)?)?;

    let body = "<h1>Feishu authorization succeeded!</h1><p>You can close this tab now.</p>";
    let resp = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(resp.as_bytes()).await;
    println!("飞书授权成功，token 已保存至 {}", token_path.display());
    Ok(())
}

pub type FeishuConnectors = (
    Option<Arc<dyn InvoiceSource>>,
    Option<Arc<dyn ApprovalProvider>>,
);

/// 若本地已配置飞书凭证与 token，则自动装配 `FeishuMailSource` 与 `FeishuApprovalProvider`
pub fn build_feishu_connectors(
    dotenv: &HashMap<String, String>,
    token_path: &Path,
    cfg: &AppConfig,
) -> FeishuConnectors {
    let Some(creds) = load_creds(dotenv) else {
        return (None, None);
    };
    let token: Option<OAuthToken> = std::fs::read_to_string(token_path)
        .ok()
        .and_then(|raw| serde_json::from_str(&raw).ok());
    if token.is_none() {
        return (None, None);
    }

    let auth = Arc::new(FeishuAuth::new(creds, token));
    let mail: Arc<dyn InvoiceSource> = Arc::new(FeishuMailSource::new(
        Arc::clone(&auth),
        cfg.allowed_download_domains.clone(),
    ));

    let approval = match (
        env_or_dotenv(dotenv, "FEISHU_APPROVAL_CODE"),
        env_or_dotenv(dotenv, "FEISHU_USER_OPEN_ID"),
    ) {
        (Some(code), Some(open_id)) => {
            let p: Arc<dyn ApprovalProvider> =
                Arc::new(FeishuApprovalProvider::new(auth, code, open_id));
            Some(p)
        }
        _ => None,
    };

    (Some(mail), approval)
}
