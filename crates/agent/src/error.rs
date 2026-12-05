use thiserror::Error;

/// `invoice-agent` 运行时与安全门禁错误类型
#[derive(Debug, Error)]
pub enum AgentError {
    #[error("tool not found: {0}")]
    ToolNotFound(String),

    #[error("external write blocked: valid approval_card_token is required")]
    InvalidApprovalToken,

    #[error("tool `{tool}` failed: {message}")]
    ToolExecution { tool: String, message: String },

    #[error("llm completion failed: {0}")]
    Llm(String),

    #[error("agent loop exceeded max steps ({0})")]
    MaxStepsExceeded(usize),

    #[error("session is not suspended waiting for a card")]
    SessionNotSuspended,

    #[error("card action mismatch: expected `{expected}`, got `{got}`")]
    CardMismatch { expected: String, got: String },
}
