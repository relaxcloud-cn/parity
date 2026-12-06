use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use chrono::{Duration, Utc};
use invoice_connector_feishu::registration::{
    AppRegistrationPoll, poll_app_registration, start_app_registration,
};
use serde_json::json;

use crate::feishu_cli::{detect_local_lark_cli_creds, render_qr_svg, upsert_dotenv};
use crate::web::server::ServerState;
use crate::web::settings_api::PendingDeviceAuth;

fn json_error(status: StatusCode, msg: impl Into<String>) -> Response {
    (status, Json(json!({ "error": msg.into() }))).into_response()
}

/// 一键探测并导入本机已配置的 `lark-cli` 飞书凭证（跨 macOS / Linux / Windows）
pub async fn post_import_local_lark_cli(State(state): State<ServerState>) -> Response {
    let Some(found) = detect_local_lark_cli_creds() else {
        return json_error(
            StatusCode::NOT_FOUND,
            "未在本机探测到 lark-cli 飞书配置文件（~/.lark-cli/config.json）",
        );
    };

    let mut pairs: Vec<(&str, &str)> = vec![
        ("FEISHU_APP_ID", found.app_id.as_str()),
        ("FEISHU_APP_SECRET", found.app_secret.as_str()),
    ];
    if let Some(ref oid) = found.user_open_id {
        pairs.push(("FEISHU_USER_OPEN_ID", oid.as_str()));
    }
    if let Err(err) = upsert_dotenv(&state.env_file, &pairs) {
        return json_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("写入本地飞书凭证失败：{err}"),
        );
    }
    state.reload();
    Json(json!({
        "ok": true,
        "source": found.source_path.display().to_string(),
        "settings": state.snapshot_settings(),
    }))
    .into_response()
}

/// 发起飞书一键网页/扫码开通应用流程（免开发者后台手动建应用）
pub async fn post_feishu_register_start(State(state): State<ServerState>) -> Response {
    let http = reqwest::Client::new();
    let start = match start_app_registration(&http).await {
        Ok(s) => s,
        Err(err) => {
            return json_error(
                StatusCode::BAD_GATEWAY,
                format!("启动飞书一键开通失败：{err}"),
            );
        }
    };
    let qr_svg = render_qr_svg(&start.verification_uri_complete);
    let expires_at = Utc::now() + Duration::seconds(i64::try_from(start.expires_in).unwrap_or(600));
    *state.pending_feishu_reg.lock().await = Some(PendingDeviceAuth {
        device_code: start.device_code,
        expires_at,
    });

    Json(json!({
        "qrSvg": qr_svg,
        "verificationUri": start.verification_uri_complete,
        "userCode": start.user_code,
        "expiresIn": start.expires_in,
        "interval": start.interval,
    }))
    .into_response()
}

/// 轮询飞书一键开通状态；完成后自动保存 `app_id` / `app_secret` / `open_id`
pub async fn get_feishu_register_poll(State(state): State<ServerState>) -> Response {
    let pending = { state.pending_feishu_reg.lock().await.clone() };
    let Some(pending) = pending else {
        return Json(json!({ "state": "idle" })).into_response();
    };
    if Utc::now() >= pending.expires_at {
        *state.pending_feishu_reg.lock().await = None;
        return Json(json!({ "state": "expired" })).into_response();
    }

    let http = reqwest::Client::new();
    match poll_app_registration(&http, &pending.device_code).await {
        Ok(AppRegistrationPoll::Pending) => Json(json!({ "state": "pending" })).into_response(),
        Ok(AppRegistrationPoll::SlowDown) => Json(json!({ "state": "slow_down" })).into_response(),
        Ok(AppRegistrationPoll::Registered(creds)) => {
            let mut pairs: Vec<(&str, &str)> = vec![
                ("FEISHU_APP_ID", creds.app_id.as_str()),
                ("FEISHU_APP_SECRET", creds.app_secret.as_str()),
            ];
            if let Some(ref oid) = creds.user_open_id {
                pairs.push(("FEISHU_USER_OPEN_ID", oid.as_str()));
            }
            if let Err(err) = upsert_dotenv(&state.env_file, &pairs) {
                return json_error(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    format!("保存新开通应用凭证失败：{err}"),
                );
            }
            *state.pending_feishu_reg.lock().await = None;
            state.reload();
            Json(json!({
                "state": "registered",
                "settings": state.snapshot_settings(),
            }))
            .into_response()
        }
        Err(err) => {
            *state.pending_feishu_reg.lock().await = None;
            Json(json!({
                "state": "error",
                "message": format!("飞书应用开通未完成：{err}"),
            }))
            .into_response()
        }
    }
}
