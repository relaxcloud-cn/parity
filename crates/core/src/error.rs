use thiserror::Error;

/// `invoice-core` 领域错误类型（库层统一使用 `thiserror`，禁止生产代码 `unwrap`）
#[derive(Debug, Error)]
pub enum CoreError {
    #[error("database error: {0}")]
    Db(#[from] rusqlite::Error),

    #[error("json serialization error: {0}")]
    Json(#[from] serde_json::Error),

    #[error("yaml configuration error: {0}")]
    Yaml(#[from] serde_yaml::Error),

    #[error("invalid financial data: {0}")]
    InvalidData(String),

    #[error("record not found: {0}")]
    NotFound(String),
}
