use std::collections::HashMap;
use std::path::Path;

use axum::body::Body;
use axum::http::{HeaderMap, HeaderValue, Method, Request, StatusCode, header};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use invoice_core::model::AppConfig;

use crate::feishu_cli::load_dotenv_map;
use crate::load_app_config;
use crate::web::server::build_server_router;
use crate::web::state::WebServerConfig;

/// Starts the full `invoice-cli` HTTP/SSE backend bound to `wcfg.addr` and serves until exit.
#[allow(clippy::implicit_hasher)]
pub async fn run_web_server(
    wcfg: WebServerConfig,
    dotenv: &HashMap<String, String>,
    cfg: &AppConfig,
) -> anyhow::Result<()> {
    let addr = wcfg.addr.clone();
    let app = build_server_router(wcfg, dotenv, cfg)?;
    let listener = tokio::net::TcpListener::bind(&addr).await?;
    println!("Invoice Agent HTTP API listening on http://{addr}");
    axum::serve(listener, app).await?;
    Ok(())
}

/// 若 `skills_dir` 缺失或为空目录，则用编译进二进制的内置技能副本补齐（不覆盖已有文件）。
///
/// 打包版桌面端与全新工作目录都可能出现空的 `skills/`，此时 Agent 会丢失全部领域技能。
pub fn ensure_skill_dir_populated(skills_dir: &Path) {
    let missing = invoice_agent::embedded_assets::embedded_skill_names()
        .iter()
        .any(|name| !skills_dir.join(name).join("SKILL.md").is_file());
    if !missing {
        return;
    }
    let report =
        invoice_agent::embedded_assets::materialize_embedded_skills(skills_dir, false).ok();
    if let Some(report) = report {
        println!(
            "Embedded skills materialized into {} ({} file(s))",
            skills_dir.display(),
            report.written
        );
    }
}

/// Ensures the runtime root contains the built-in domain skills and system prompt.
///
/// Packaged desktop installs have no repository checkout, so the embedded copies shipped
/// inside the binary are materialized into `root`. `overwrite = false` only fills in
/// missing files (never clobbers local edits); `overwrite = true` refreshes them so an
/// app upgrade picks up new skill revisions.
pub fn ensure_runtime_assets(root: &Path, overwrite: bool) -> anyhow::Result<()> {
    let report = invoice_agent::embedded_assets::materialize_runtime_assets(root, overwrite)?;
    if report.written > 0 {
        println!(
            "Embedded runtime assets ready: {} file(s) written, {} skipped (root: {})",
            report.written,
            report.skipped,
            root.display()
        );
    }
    Ok(())
}

/// Starts the full `invoice-cli` HTTP/SSE backend on `127.0.0.1:0` (ephemeral free port)
/// using `root` as the base directory for `.env`, `config/rules.yaml`, `data/`, `skills/`,
/// and `output/`. Returns the bound local TCP port.
pub async fn start_embedded_server_in_dir(root: &Path) -> anyhow::Result<u16> {
    ensure_runtime_assets(root, false)?;
    let wcfg = WebServerConfig {
        addr: "127.0.0.1:0".to_string(),
        db_path: root.join("data/ledger.db"),
        env_file: root.join(".env"),
        config_path: root.join("config/rules.yaml"),
        feishu_token_path: root.join("data/feishu_token.json"),
        skills_dir: root.join("skills"),
        output_dir: root.join("output"),
    };
    let dotenv = load_dotenv_map(&wcfg.env_file);
    let cfg = load_app_config(&wcfg.config_path);
    start_embedded_server(wcfg, &dotenv, &cfg).await
}

/// Starts the full `invoice-cli` HTTP/SSE backend in a background tokio task on a free
/// loopback port, with CORS enabled for Tauri `WebView` and local dev origins.
#[allow(clippy::implicit_hasher)]
pub async fn start_embedded_server(
    wcfg: WebServerConfig,
    dotenv: &HashMap<String, String>,
    cfg: &AppConfig,
) -> anyhow::Result<u16> {
    let app =
        build_server_router(wcfg, dotenv, cfg)?.layer(middleware::from_fn(local_webview_cors));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await?;
    let port = listener.local_addr()?.port();
    tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });
    Ok(port)
}

fn is_allowed_origin(origin: &str) -> bool {
    matches!(
        origin,
        "tauri://localhost" | "http://tauri.localhost" | "https://tauri.localhost"
    ) || origin.starts_with("http://localhost:")
        || origin.starts_with("http://127.0.0.1:")
        || origin == "http://localhost"
        || origin == "http://127.0.0.1"
}

fn apply_cors_headers(headers: &mut HeaderMap, origin: Option<&str>) {
    if let Some(orig) = origin
        && is_allowed_origin(orig)
        && let Ok(val) = HeaderValue::from_str(orig)
    {
        headers.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, val);
        headers.insert(header::VARY, HeaderValue::from_static("Origin"));
    }
    headers.insert(
        header::ACCESS_CONTROL_ALLOW_METHODS,
        HeaderValue::from_static("GET, POST, PUT, DELETE, OPTIONS"),
    );
    headers.insert(
        header::ACCESS_CONTROL_ALLOW_HEADERS,
        HeaderValue::from_static("Content-Type, Authorization, Accept, X-Requested-With"),
    );
}

async fn local_webview_cors(req: Request<Body>, next: Next) -> Response {
    let origin = req
        .headers()
        .get(header::ORIGIN)
        .and_then(|v| v.to_str().ok())
        .map(str::to_string);

    if req.method() == Method::OPTIONS {
        let mut resp = StatusCode::NO_CONTENT.into_response();
        apply_cors_headers(resp.headers_mut(), origin.as_deref());
        return resp;
    }

    let mut resp = next.run(req).await;
    apply_cors_headers(resp.headers_mut(), origin.as_deref());
    resp
}

#[cfg(test)]
mod tests {
    use super::is_allowed_origin;

    #[test]
    fn allows_tauri_and_loopback_origins_only() {
        assert!(is_allowed_origin("tauri://localhost"));
        assert!(is_allowed_origin("http://tauri.localhost"));
        assert!(is_allowed_origin("https://tauri.localhost"));
        assert!(is_allowed_origin("http://localhost:1420"));
        assert!(is_allowed_origin("http://127.0.0.1:1421"));
        assert!(!is_allowed_origin("https://evil.example.com"));
        assert!(!is_allowed_origin("http://localhost.evil.com"));
    }
}
