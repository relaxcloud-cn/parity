use std::sync::Mutex;

use chrono::{DateTime, Duration, Utc};
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::error::FeishuError;

pub const DEFAULT_FEISHU_BASE_URL: &str = "https://open.feishu.cn";
pub const DEFAULT_FEISHU_ACCOUNTS_URL: &str = "https://accounts.feishu.cn";

/// OAuth 2.0 Device Flow 启动结果（无需回调地址，直接生成二维码扫码授权）
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DeviceAuthStart {
    pub device_code: String,
    pub user_code: String,
    pub verification_uri_complete: String,
    pub expires_in: u64,
    pub interval: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DevicePollOutcome {
    Pending,
    SlowDown,
    Authorized(OAuthToken),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FeishuCredentials {
    pub app_id: String,
    pub app_secret: String,
    pub base_url: String,
}

impl FeishuCredentials {
    pub fn new(app_id: impl Into<String>, app_secret: impl Into<String>) -> Self {
        Self {
            app_id: app_id.into(),
            app_secret: app_secret.into(),
            base_url: DEFAULT_FEISHU_BASE_URL.to_string(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OAuthToken {
    pub access_token: String,
    pub refresh_token: String,
    pub expires_at: DateTime<Utc>,
}

#[derive(Debug, Deserialize)]
struct OAuthTokenResponse {
    #[serde(default)]
    code: i64,
    #[serde(default)]
    msg: String,
    error: Option<String>,
    access_token: Option<String>,
    refresh_token: Option<String>,
    expires_in: Option<i64>,
}

#[derive(Debug, Deserialize)]
struct DeviceAuthResponse {
    device_code: Option<String>,
    user_code: Option<String>,
    verification_uri_complete: Option<String>,
    #[serde(default = "default_expires")]
    expires_in: u64,
    #[serde(default = "default_interval")]
    interval: u64,
    error: Option<String>,
    error_description: Option<String>,
}

fn default_expires() -> u64 {
    600
}

fn default_interval() -> u64 {
    5
}

/// 飞书 OAuth 2.0 认证与自动续期管理器
#[derive(Debug)]
pub struct FeishuAuth {
    creds: FeishuCredentials,
    http: Client,
    token: Mutex<Option<OAuthToken>>,
}

impl FeishuAuth {
    pub fn new(creds: FeishuCredentials, initial_token: Option<OAuthToken>) -> Self {
        Self {
            creds,
            http: Client::new(),
            token: Mutex::new(initial_token),
        }
    }

    pub fn base_url(&self) -> &str {
        self.creds.base_url.trim_end_matches('/')
    }

    pub fn http(&self) -> &Client {
        &self.http
    }

    /// 生成浏览器扫码登录授权链接（用于桌面端一键连接飞书，自动 URL 编码参数）
    pub fn build_authorize_url(&self, redirect_uri: &str, state: &str, scope: &str) -> String {
        let base = format!("{}/open-apis/authen/v1/authorize", self.base_url());
        reqwest::Url::parse_with_params(
            &base,
            &[
                ("app_id", self.creds.app_id.as_str()),
                ("redirect_uri", redirect_uri),
                ("scope", scope),
                ("state", state),
            ],
        )
        .map_or(base, String::from)
    }

    pub async fn exchange_code(
        &self,
        code: &str,
        redirect_uri: &str,
        now: DateTime<Utc>,
    ) -> Result<OAuthToken, FeishuError> {
        let url = format!("{}/open-apis/authen/v2/oauth/token", self.base_url());
        let resp: OAuthTokenResponse = self
            .http
            .post(url)
            .json(&json!({
                "grant_type": "authorization_code",
                "client_id": self.creds.app_id,
                "client_secret": self.creds.app_secret,
                "code": code,
                "redirect_uri": redirect_uri,
            }))
            .send()
            .await?
            .json()
            .await?;

        let tok = parse_oauth_response(resp, now)?;
        if let Ok(mut guard) = self.token.lock() {
            *guard = Some(tok.clone());
        }
        Ok(tok)
    }

    /// 启动飞书 OAuth 2.0 Device Flow（返回扫码链接与 `device_code`，无需配置回调 URL）
    pub async fn start_device_authorization(
        &self,
        scope: &str,
    ) -> Result<DeviceAuthStart, FeishuError> {
        let url = format!("{DEFAULT_FEISHU_ACCOUNTS_URL}/oauth/v1/device_authorization");
        let resp: DeviceAuthResponse = self
            .http
            .post(url)
            .basic_auth(&self.creds.app_id, Some(&self.creds.app_secret))
            .form(&[("client_id", self.creds.app_id.as_str()), ("scope", scope)])
            .send()
            .await?
            .json()
            .await?;

        if let Some(err) = resp.error {
            return Err(FeishuError::InvalidResponse(format!(
                "{err}: {}",
                resp.error_description.unwrap_or_default()
            )));
        }
        Ok(DeviceAuthStart {
            device_code: resp
                .device_code
                .ok_or_else(|| FeishuError::InvalidResponse("missing device_code".to_string()))?,
            user_code: resp.user_code.unwrap_or_default(),
            verification_uri_complete: resp.verification_uri_complete.ok_or_else(|| {
                FeishuError::InvalidResponse("missing verification_uri_complete".to_string())
            })?,
            expires_in: resp.expires_in,
            interval: resp.interval,
        })
    }

    /// 轮询一次 Device Flow 授权结果；用户手机扫码确认后自动落入缓存
    pub async fn poll_device_token(
        &self,
        device_code: &str,
        now: DateTime<Utc>,
    ) -> Result<DevicePollOutcome, FeishuError> {
        let url = format!("{}/open-apis/authen/v2/oauth/token", self.base_url());
        let resp: OAuthTokenResponse = self
            .http
            .post(url)
            .form(&[
                ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
                ("device_code", device_code),
                ("client_id", self.creds.app_id.as_str()),
                ("client_secret", self.creds.app_secret.as_str()),
            ])
            .send()
            .await?
            .json()
            .await?;

        match resp.error.as_deref() {
            Some("authorization_pending") => Ok(DevicePollOutcome::Pending),
            Some("slow_down") => Ok(DevicePollOutcome::SlowDown),
            Some(other) => Err(FeishuError::InvalidResponse(format!(
                "oauth error: {other}"
            ))),
            None => {
                let tok = parse_oauth_response(resp, now)?;
                if let Ok(mut guard) = self.token.lock() {
                    *guard = Some(tok.clone());
                }
                Ok(DevicePollOutcome::Authorized(tok))
            }
        }
    }

    /// 获取可用 `user_access_token`；若距过期不足 60 秒则自动用 `refresh_token` 续期
    pub async fn valid_access_token(&self, now: DateTime<Utc>) -> Result<String, FeishuError> {
        let current = self
            .token
            .lock()
            .ok()
            .and_then(|g| g.clone())
            .ok_or(FeishuError::AuthRequired)?;

        if current.expires_at > now + Duration::seconds(60) {
            return Ok(current.access_token);
        }

        let url = format!("{}/open-apis/authen/v2/oauth/token", self.base_url());
        let resp: OAuthTokenResponse = self
            .http
            .post(url)
            .json(&json!({
                "grant_type": "refresh_token",
                "client_id": self.creds.app_id,
                "client_secret": self.creds.app_secret,
                "refresh_token": current.refresh_token,
            }))
            .send()
            .await?
            .json()
            .await?;

        let refreshed = parse_oauth_response(resp, now)?;
        let access = refreshed.access_token.clone();
        if let Ok(mut guard) = self.token.lock() {
            *guard = Some(refreshed);
        }
        Ok(access)
    }

    /// 获取企业自建应用 `tenant_access_token`（飞书审批 v4 接口要求应用身份凭证）
    pub async fn tenant_access_token(&self) -> Result<String, FeishuError> {
        #[derive(Deserialize)]
        struct TenantTokenResp {
            code: i64,
            #[serde(default)]
            msg: String,
            tenant_access_token: Option<String>,
        }
        let url = format!(
            "{}/open-apis/auth/v3/tenant_access_token/internal",
            self.base_url()
        );
        let resp: TenantTokenResp = self
            .http
            .post(url)
            .json(&json!({
                "app_id": self.creds.app_id,
                "app_secret": self.creds.app_secret,
            }))
            .send()
            .await?
            .json()
            .await?;
        if resp.code != 0 {
            return Err(FeishuError::Api {
                code: resp.code,
                msg: resp.msg,
            });
        }
        resp.tenant_access_token
            .ok_or_else(|| FeishuError::InvalidResponse("missing tenant_access_token".to_string()))
    }

    /// 自动获取当前扫码登录用户的 `open_id`（免手动查 ID）
    pub async fn fetch_user_open_id(&self) -> Result<String, FeishuError> {
        #[derive(Deserialize)]
        struct UserInfoResp {
            code: i64,
            #[serde(default)]
            msg: String,
            data: Option<UserInfoData>,
        }
        #[derive(Deserialize)]
        struct UserInfoData {
            open_id: Option<String>,
        }
        let token = self.valid_access_token(Utc::now()).await?;
        let url = format!("{}/open-apis/authen/v1/user_info", self.base_url());
        let resp: UserInfoResp = self
            .http
            .get(url)
            .bearer_auth(&token)
            .send()
            .await?
            .json()
            .await?;
        if resp.code != 0 {
            return Err(FeishuError::Api {
                code: resp.code,
                msg: resp.msg,
            });
        }
        resp.data
            .and_then(|d| d.open_id)
            .filter(|s| !s.trim().is_empty())
            .ok_or_else(|| FeishuError::InvalidResponse("missing user open_id".to_string()))
    }
}

fn parse_oauth_response(
    resp: OAuthTokenResponse,
    now: DateTime<Utc>,
) -> Result<OAuthToken, FeishuError> {
    if resp.code != 0 {
        return Err(FeishuError::Api {
            code: resp.code,
            msg: resp.msg,
        });
    }
    let access_token = resp
        .access_token
        .ok_or_else(|| FeishuError::InvalidResponse("missing access_token".to_string()))?;
    let refresh_token = resp.refresh_token.unwrap_or_default();
    let expires_in = resp.expires_in.unwrap_or(7200);
    Ok(OAuthToken {
        access_token,
        refresh_token,
        expires_at: now + Duration::seconds(expires_in),
    })
}
