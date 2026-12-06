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

    #[error("本次核验步骤已达上限（{0} 步），已暂停执行，请输入「继续」推进剩余核验")]
    MaxStepsExceeded(usize),

    #[error("session is not suspended waiting for a card")]
    SessionNotSuspended,

    #[error("card action mismatch: expected `{expected}`, got `{got}`")]
    CardMismatch { expected: String, got: String },
}
