use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use chrono::{DateTime, Duration, Utc};
use invoice_connector_feishu::approval::discover_approval_templates;
use invoice_connector_feishu::auth::{DevicePollOutcome, FeishuAuth};
use invoice_connector_feishu::error::FeishuError;
use invoice_connector_mail::GenericMailSource;
use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::feishu_cli::{
    FEISHU_OAUTH_SCOPES, detect_local_lark_cli_creds, env_or_dotenv, load_creds, render_qr_svg,
    save_token, upsert_dotenv,
};
use crate::mail_accounts_store::{
    MailAccountUpdate, mail_accounts_path_from, resolve_account_for_test,
};
use crate::settings_store::{
    DesktopStatus, SettingsPayload, UpdateSettingsRequest, apply_settings_update,
};
use crate::web::server::ServerState;

#[derive(Debug, Clone)]
pub struct PendingDeviceAuth {
    pub device_code: String,
    pub expires_at: DateTime<Utc>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FeishuAuthStartRequest {
    pub app_id: Option<String>,
    pub app_secret: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FeishuAuthStartResponse {
    pub qr_svg: String,
    pub verification_uri: String,
    pub user_code: String,
    pub expires_in: u64,
    pub interval: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FeishuAuthPollResponse {
    pub state: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status: Option<DesktopStatus>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DisconnectResponse {
    pub status: DesktopStatus,
}

fn json_error(status: StatusCode, msg: impl Into<String>) -> Response {
    (status, Json(json!({ "error": msg.into() }))).into_response()
}

pub async fn get_settings(State(state): State<ServerState>) -> Json<SettingsPayload> {
    Json(state.snapshot_settings())
}

pub async fn put_settings(
    State(state): State<ServerState>,
    Json(req): Json<UpdateSettingsRequest>,
) -> Response {
    let update_res = {
        let Ok(mut cfg) = state.cfg.write() else {
            return json_error(StatusCode::INTERNAL_SERVER_ERROR, "配置锁异常");
        };
        apply_settings_update(
            &state.env_file,
            &state.config_path,
            &state.feishu_token_path,
            &mut cfg,
            &req,
        )
    };
    if let Err(err) = update_res {
        return json_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("保存配置失败：{err}"),
        );
    }
    state.reload();
    if req
        .feishu
        .as_ref()
        .and_then(|f| f.approval_code.as_deref())
        .is_some_and(|c| !c.trim().is_empty())
    {
        let bg_state = state.clone();
        tokio::spawn(async move {
            let _ =
                crate::web::feishu_approvals::sync_feishu_approvals_into_ledger(&bg_state).await;
        });
    }
    Json(state.snapshot_settings()).into_response()
}

pub async fn start_feishu_auth(
    State(state): State<ServerState>,
    body: Option<Json<FeishuAuthStartRequest>>,
) -> Response {
    if let Some(Json(req)) = body {
        let mut updates = Vec::new();
        if let Some(id) = req.app_id.as_deref().map(str::trim)
            && !id.is_empty()
        {
            updates.push(("FEISHU_APP_ID", id));
        }
        if let Some(secret) = req.app_secret.as_deref().map(str::trim)
            && !secret.is_empty()
        {
            updates.push(("FEISHU_APP_SECRET", secret));
        }
        if !updates.is_empty() {
            if let Err(err) = upsert_dotenv(&state.env_file, &updates) {
                return json_error(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    format!("保存飞书凭证失败：{err}"),
                );
            }
            state.reload();
        }
    }

    let mut creds = {
        let Ok(dotenv) = state.dotenv.read() else {
            return json_error(StatusCode::INTERNAL_SERVER_ERROR, "配置锁异常");
        };
        load_creds(&dotenv)
    };
    if creds.is_none()
        && let Some(found) = detect_local_lark_cli_creds()
    {
        let mut pairs: Vec<(&str, &str)> = vec![
            ("FEISHU_APP_ID", found.app_id.as_str()),
            ("FEISHU_APP_SECRET", found.app_secret.as_str()),
        ];
        if let Some(ref oid) = found.user_open_id {
            pairs.push(("FEISHU_USER_OPEN_ID", oid.as_str()));
        }
        if upsert_dotenv(&state.env_file, &pairs).is_ok() {
            state.reload();
            creds = state.dotenv.read().ok().and_then(|d| load_creds(&d));
        }
    }
    let Some(creds) = creds else {
        return json_error(
            StatusCode::BAD_REQUEST,
            "请先点击「网页 / 扫码一键开通飞书应用」或导入本机 lark-cli 配置",
        );
    };

    let auth = FeishuAuth::new(creds, None);
    let start = match auth.start_device_authorization(FEISHU_OAUTH_SCOPES).await {
        Ok(s) => s,
        Err(err) => {
            return json_error(
                StatusCode::BAD_GATEWAY,
                format!("向飞书申请扫码会话失败：{err}"),
            );
        }
    };

    let ttl = i64::try_from(start.expires_in).unwrap_or(600);
    {
        let mut guard = state.pending_feishu_auth.lock().await;
        *guard = Some(PendingDeviceAuth {
            device_code: start.device_code,
            expires_at: Utc::now() + Duration::seconds(ttl),
        });
    }

    let qr_svg = render_qr_svg(&start.verification_uri_complete);
    Json(FeishuAuthStartResponse {
        qr_svg,
        verification_uri: start.verification_uri_complete,
        user_code: start.user_code,
        expires_in: start.expires_in,
        interval: start.interval.max(3),
    })
    .into_response()
}

pub async fn poll_feishu_auth(State(state): State<ServerState>) -> Response {
    let pending = {
        let mut guard = state.pending_feishu_auth.lock().await;
        match guard.as_ref() {
            Some(p) if Utc::now() < p.expires_at => Some(p.clone()),
            _ => {
                *guard = None;
                None
            }
        }
    };
    let Some(pending) = pending else {
        return Json(FeishuAuthPollResponse {
            state: "expired".to_string(),
            message: Some("二维码已过期，请重新生成".to_string()),
            status: None,
        })
        .into_response();
    };

    let creds = {
        let Ok(dotenv) = state.dotenv.read() else {
            return json_error(StatusCode::INTERNAL_SERVER_ERROR, "配置锁异常");
        };
        load_creds(&dotenv)
    };
    let Some(creds) = creds else {
        return json_error(StatusCode::BAD_REQUEST, "未找到飞书应用凭证");
    };

    let auth = FeishuAuth::new(creds, None);
    match auth
        .poll_device_token(&pending.device_code, Utc::now())
        .await
    {
        Ok(DevicePollOutcome::Pending) => Json(FeishuAuthPollResponse {
            state: "pending".to_string(),
            message: None,
            status: None,
        })
        .into_response(),
        Ok(DevicePollOutcome::SlowDown) => Json(FeishuAuthPollResponse {
            state: "slow_down".to_string(),
            message: None,
            status: None,
        })
        .into_response(),
        Ok(DevicePollOutcome::Authorized(token)) => {
            if let Err(err) = save_token(&state.feishu_token_path, &token) {
                return json_error(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    format!("保存飞书令牌失败：{err}"),
                );
            }
            *state.pending_feishu_auth.lock().await = None;
            state.reload();
            Json(FeishuAuthPollResponse {
                state: "authorized".to_string(),
                message: None,
                status: Some(state.current_status()),
            })
            .into_response()
        }
        Err(err) => {
            *state.pending_feishu_auth.lock().await = None;
            Json(FeishuAuthPollResponse {
                state: "error".to_string(),
                message: Some(format!("授权未完成：{err}")),
                status: None,
            })
            .into_response()
        }
    }
}

pub async fn disconnect_feishu(State(state): State<ServerState>) -> Response {
    if let Err(err) = std::fs::remove_file(&state.feishu_token_path)
        && err.kind() != std::io::ErrorKind::NotFound
    {
        return json_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("清除飞书令牌失败：{err}"),
        );
    }
    *state.pending_feishu_auth.lock().await = None;
    state.reload();
    Json(DisconnectResponse {
        status: state.current_status(),
    })
    .into_response()
}

fn extract_feishu_grant_url(msg: &str) -> Option<String> {
    let start = msg.find("https://open.feishu.cn/app/")?;
    let rest = &msg[start..];
    let end = rest
        .find(|c: char| c.is_whitespace() || matches!(c, '"' | '\'' | ')' | ']' | '，' | '。'))
        .unwrap_or(rest.len());
    let url = &rest[..end];
    (!url.is_empty()).then(|| url.to_string())
}

pub async fn get_feishu_approval_templates(State(state): State<ServerState>) -> Response {
    let (creds, existing_open_id) = {
        let Ok(dotenv) = state.dotenv.read() else {
            return json_error(StatusCode::INTERNAL_SERVER_ERROR, "配置锁异常");
        };
        (
            load_creds(&dotenv),
            env_or_dotenv(&dotenv, "FEISHU_USER_OPEN_ID"),
        )
    };
    let Some(creds) = creds else {
        return json_error(
            StatusCode::BAD_REQUEST,
            "请先填写并保存飞书 App ID 和 App Secret",
        );
    };

    let user_token = std::fs::read_to_string(&state.feishu_token_path)
        .ok()
        .and_then(|raw| serde_json::from_str(&raw).ok());
    let auth = FeishuAuth::new(creds, user_token).with_token_path(&state.feishu_token_path);

    let open_id = match existing_open_id {
        Some(id) if !id.trim().is_empty() => id,
        _ => match auth.fetch_user_open_id().await {
            Ok(id) => {
                let _ = upsert_dotenv(&state.env_file, &[("FEISHU_USER_OPEN_ID", id.as_str())]);
                state.reload();
                id
            }
            Err(_) => {
                return json_error(
                    StatusCode::BAD_REQUEST,
                    "请先扫码授权飞书，以自动识别当前员工身份",
                );
            }
        },
    };

    match discover_approval_templates(&auth, &open_id).await {
        Ok(templates) => Json(json!({
            "ok": true,
            "userOpenId": open_id,
            "templates": templates,
        }))
        .into_response(),
        Err(FeishuError::Api {
            code: 99_991_672,
            msg,
        }) => Json(json!({
            "ok": false,
            "errorCode": 99_991_672,
            "message": "飞书应用尚未开通「审批列表读取」权限，请点击下方按钮前往飞书开放平台一键开通后重新拉取。",
            "grantUrl": extract_feishu_grant_url(&msg),
            "userOpenId": open_id,
            "templates": [],
        }))
        .into_response(),
        Err(err) => json_error(
            StatusCode::BAD_GATEWAY,
            format!("拉取飞书审批模板失败：{err}"),
        ),
    }
}

pub async fn post_test_mail_account(
    State(state): State<ServerState>,
    Json(req): Json<MailAccountUpdate>,
) -> Response {
    let mail_path = mail_accounts_path_from(&state.feishu_token_path);
    let account = match resolve_account_for_test(&mail_path, &req) {
        Ok(acc) => acc,
        Err(err) => return json_error(StatusCode::BAD_REQUEST, err.to_string()),
    };
    let source = GenericMailSource::new(account, Vec::new());
    match source.test_connection().await {
        Ok(message) => Json(json!({ "ok": true, "message": message })).into_response(),
        Err(err) => json_error(StatusCode::BAD_GATEWAY, format!("连接测试失败：{err}")),
    }
}
