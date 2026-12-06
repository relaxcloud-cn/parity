use serde::{Deserialize, Serialize};

use crate::error::FeishuError;

const REGISTRATION_URL: &str = "https://accounts.feishu.cn/oauth/v1/app/registration";

/// 飞书一键扫码/网页开通 `PersonalAgent` 应用的初始响应
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppRegistrationStart {
    pub device_code: String,
    pub user_code: String,
    pub verification_uri: String,
    pub verification_uri_complete: String,
    pub expires_in: u64,
    pub interval: u64,
}

/// 一键开通应用成功后的凭证结果
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RegisteredAppCreds {
    pub app_id: String,
    pub app_secret: String,
    pub user_open_id: Option<String>,
}

/// 一键开通应用轮询结果
#[derive(Debug, Clone)]
pub enum AppRegistrationPoll {
    Pending,
    SlowDown,
    Registered(RegisteredAppCreds),
}

#[derive(Debug, Deserialize)]
struct BeginResp {
    device_code: Option<String>,
    user_code: Option<String>,
    verification_uri: Option<String>,
    verification_uri_complete: Option<String>,
    expires_in: Option<u64>,
    interval: Option<u64>,
    error: Option<String>,
    error_description: Option<String>,
}

#[derive(Debug, Deserialize)]
struct PollUserInfo {
    open_id: Option<String>,
}

#[derive(Debug, Deserialize)]
struct PollResp {
    client_id: Option<String>,
    client_secret: Option<String>,
    user_info: Option<PollUserInfo>,
    error: Option<String>,
    error_description: Option<String>,
}

/// 发起飞书一键开通应用流程（无需用户进入开发者后台手动建应用）
pub async fn start_app_registration(
    http: &reqwest::Client,
) -> Result<AppRegistrationStart, FeishuError> {
    let resp: BeginResp = http
        .post(REGISTRATION_URL)
        .form(&[
            ("action", "begin"),
            ("archetype", "PersonalAgent"),
            ("auth_method", "client_secret"),
            ("request_user_info", "open_id"),
        ])
        .send()
        .await?
        .json()
        .await?;

    if let Some(err) = resp.error {
        return Err(FeishuError::InvalidResponse(
            resp.error_description.unwrap_or(err),
        ));
    }

    let device_code = resp
        .device_code
        .ok_or_else(|| FeishuError::InvalidResponse("missing registration device_code".into()))?;
    let verification_uri = resp
        .verification_uri
        .unwrap_or_else(|| "https://open.feishu.cn/page/launcher".to_string());
    let verification_uri_complete = resp
        .verification_uri_complete
        .unwrap_or_else(|| verification_uri.clone());

    Ok(AppRegistrationStart {
        device_code,
        user_code: resp.user_code.unwrap_or_default(),
        verification_uri,
        verification_uri_complete,
        expires_in: resp.expires_in.unwrap_or(600),
        interval: resp.interval.unwrap_or(5).max(3),
    })
}

/// 轮询飞书一键开通应用结果；成功后直接返回新创建的 `app_id` 与 `app_secret`
pub async fn poll_app_registration(
    http: &reqwest::Client,
    device_code: &str,
) -> Result<AppRegistrationPoll, FeishuError> {
    let resp: PollResp = http
        .post(REGISTRATION_URL)
        .form(&[("action", "poll"), ("device_code", device_code)])
        .send()
        .await?
        .json()
        .await?;

    match resp.error.as_deref() {
        Some("authorization_pending") => Ok(AppRegistrationPoll::Pending),
        Some("slow_down") => Ok(AppRegistrationPoll::SlowDown),
        Some(other) => Err(FeishuError::InvalidResponse(
            resp.error_description.unwrap_or_else(|| other.to_string()),
        )),
        None => {
            let app_id = resp
                .client_id
                .filter(|s| !s.trim().is_empty())
                .ok_or_else(|| FeishuError::InvalidResponse("missing client_id".into()))?;
            let app_secret = resp
                .client_secret
                .filter(|s| !s.trim().is_empty())
                .ok_or_else(|| FeishuError::InvalidResponse("missing client_secret".into()))?;
            let user_open_id = resp
                .user_info
                .and_then(|u| u.open_id)
                .filter(|s| !s.trim().is_empty());
            Ok(AppRegistrationPoll::Registered(RegisteredAppCreds {
                app_id,
                app_secret,
                user_open_id,
            }))
        }
    }
}
