use std::sync::Mutex;

use chrono::{DateTime, Duration, Utc};
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::error::FeishuError;

pub const DEFAULT_FEISHU_BASE_URL: &str = "https://open.feishu.cn";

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
    access_token: Option<String>,
    refresh_token: Option<String>,
    expires_in: Option<i64>,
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

    /// 生成浏览器扫码登录授权链接（用于桌面端一键连接飞书）
    pub fn build_authorize_url(&self, redirect_uri: &str, state: &str, scope: &str) -> String {
        format!(
            "{}/open-apis/authen/v1/authorize?app_id={}&redirect_uri={}&scope={}&state={}",
            self.base_url(),
            self.creds.app_id,
            redirect_uri,
            scope,
            state
        )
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
