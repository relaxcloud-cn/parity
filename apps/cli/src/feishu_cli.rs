use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use anyhow::Context;
use chrono::Utc;
use invoice_connector_feishu::approval::FeishuApprovalProvider;
use invoice_connector_feishu::auth::{
    DevicePollOutcome, FeishuAuth, FeishuCredentials, OAuthToken,
};
use invoice_connector_feishu::mail::FeishuMailSource;
use invoice_core::model::{AppConfig, ApprovalProvider, InvoiceSource};
use qrcode::QrCode;
use qrcode::render::{svg, unicode};

pub const FEISHU_OAUTH_SCOPES: &str = "offline_access mail:user_mailbox.folder:read \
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

pub fn load_creds(dotenv: &HashMap<String, String>) -> Option<FeishuCredentials> {
    let app_id = env_or_dotenv(dotenv, "FEISHU_APP_ID")?;
    let app_secret = env_or_dotenv(dotenv, "FEISHU_APP_SECRET")?;
    Some(FeishuCredentials::new(app_id, app_secret))
}

pub fn save_token(token_path: &Path, token: &OAuthToken) -> anyhow::Result<()> {
    if let Some(parent) = token_path.parent()
        && !parent.as_os_str().is_empty()
    {
        std::fs::create_dir_all(parent)?;
    }
    std::fs::write(token_path, serde_json::to_string_pretty(token)?)?;
    Ok(())
}

/// 生成可用于浏览器直接渲染的 SVG 二维码（离线本地生成，不泄露授权链接）
pub fn render_qr_svg(url: &str) -> String {
    QrCode::new(url.as_bytes()).map_or_else(
        |_| String::new(),
        |code| {
            code.render::<svg::Color<'_>>()
                .min_dimensions(220, 220)
                .quiet_zone(true)
                .dark_color(svg::Color("#1d1d1f"))
                .light_color(svg::Color("#ffffff"))
                .build()
        },
    )
}

/// 增量更新 `.env` 文件：保留原注释与其他键，更新或追加指定键值
pub fn upsert_dotenv(path: &Path, updates: &[(&str, &str)]) -> anyhow::Result<()> {
    if let Some(parent) = path.parent()
        && !parent.as_os_str().is_empty()
    {
        std::fs::create_dir_all(parent)?;
    }
    let existing = std::fs::read_to_string(path).unwrap_or_default();
    let mut pending: HashMap<&str, &str> = updates.iter().copied().collect();
    let mut lines: Vec<String> = Vec::new();

    for raw_line in existing.lines() {
        let trimmed = raw_line.trim();
        if !trimmed.is_empty()
            && !trimmed.starts_with('#')
            && let Some((k, _)) = trimmed.split_once('=')
        {
            let key = k.trim();
            if let Some(new_val) = pending.remove(key) {
                lines.push(format!("{key}={new_val}"));
                continue;
            }
        }
        lines.push(raw_line.to_string());
    }

    for (key, val) in updates {
        if pending.remove(key).is_some() {
            lines.push(format!("{key}={val}"));
        }
    }

    let mut content = lines.join("\n");
    if !content.is_empty() {
        content.push('\n');
    }
    std::fs::write(path, content)?;
    Ok(())
}

fn render_qr_terminal(url: &str) -> String {
    QrCode::new(url.as_bytes()).map_or_else(
        |_| String::new(),
        |code| {
            code.render::<unicode::Dense1x2>()
                .dark_color(unicode::Dense1x2::Light)
                .light_color(unicode::Dense1x2::Dark)
                .quiet_zone(true)
                .build()
        },
    )
}

/// 纯 Rust 飞书 OAuth Device Flow 登录：终端直接显示二维码，手机飞书扫码确认后自动落盘 token（零回调端口）
pub async fn run_feishu_login(
    dotenv: &HashMap<String, String>,
    token_path: &Path,
) -> anyhow::Result<()> {
    let creds =
        load_creds(dotenv).context("请先在本地 .env 中填写 FEISHU_APP_ID 和 FEISHU_APP_SECRET")?;
    let auth = FeishuAuth::new(creds, None);
    let start = auth.start_device_authorization(FEISHU_OAUTH_SCOPES).await?;

    let qr = render_qr_terminal(&start.verification_uri_complete);
    println!("请使用飞书扫码（或在任意设备浏览器打开链接）完成授权：\n");
    if !qr.is_empty() {
        println!("{qr}\n");
    }
    println!("授权链接: {}", start.verification_uri_complete);
    println!("验证码  : {}", start.user_code);
    println!("等待手机确认中（有效期 {} 秒）...", start.expires_in);

    let mut interval_secs = start.interval.max(3);
    let deadline = tokio::time::Instant::now() + Duration::from_secs(start.expires_in);

    while tokio::time::Instant::now() < deadline {
        tokio::time::sleep(Duration::from_secs(interval_secs)).await;
        match auth
            .poll_device_token(&start.device_code, Utc::now())
            .await?
        {
            DevicePollOutcome::Pending => {}
            DevicePollOutcome::SlowDown => interval_secs += 2,
            DevicePollOutcome::Authorized(token) => {
                save_token(token_path, &token)?;
                println!("飞书授权成功！token 已保存至 {}", token_path.display());
                return Ok(());
            }
        }
    }

    anyhow::bail!("授权超时，请重新运行 invoice-cli feishu-login")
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
    let mail: Arc<dyn InvoiceSource> = Arc::new(
        FeishuMailSource::new(Arc::clone(&auth), cfg.allowed_download_domains.clone())
            .with_download_dir(std::path::PathBuf::from("data/attachments")),
    );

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
