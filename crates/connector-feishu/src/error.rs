use thiserror::Error;

/// 飞书 `OpenAPI` 连接器领域错误（零 `lark-cli` 依赖，纯 Rust HTTP 客户端）
#[derive(Debug, Error)]
pub enum FeishuError {
    #[error("http transport error: {0}")]
    Http(#[from] reqwest::Error),

    #[error("feishu api error (code {code}): {msg}")]
    Api { code: i64, msg: String },

    #[error("feishu user authorization required (please connect Feishu in settings)")]
    AuthRequired,

    #[error("invalid feishu response: {0}")]
    InvalidResponse(String),
}
