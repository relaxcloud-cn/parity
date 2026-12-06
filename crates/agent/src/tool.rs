use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

use crate::agui::AgUiCard;
use crate::error::AgentError;

/// 工具权限分级（`ExternalWrite` 强制校验一次性 `approval_card_token`）
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ToolPermission {
    ReadOnly,
    LocalWrite,
    ExternalRead,
    HitlCard,
    ExternalWrite,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ToolSpec {
    pub name: String,
    pub description: String,
    pub parameters_schema: Value,
    pub permission: ToolPermission,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ToolCall {
    pub id: String,
    pub name: String,
    pub arguments: Value,
}

/// 工具执行结果：正常返回 JSON，或发射 AG-UI 卡片并挂起主循环
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ToolOutcome {
    Completed(Value),
    SuspendForCard(AgUiCard),
}

/// 运行时安全上下文：管理经由 AG-UI 确认卡签发的一次性外部写操作令牌与当前报销批次上下文
#[derive(Debug, Default, Clone)]
pub struct ToolContext {
    approval_tokens: Arc<Mutex<HashSet<String>>>,
    batch_id: Option<String>,
}

impl ToolContext {
    pub fn new() -> Self {
        Self::default()
    }

    #[must_use]
    pub fn with_batch_id(&self, batch_id: impl Into<String>) -> Self {
        Self {
            approval_tokens: Arc::clone(&self.approval_tokens),
            batch_id: Some(batch_id.into()),
        }
    }

    pub fn batch_id(&self) -> Option<&str> {
        self.batch_id.as_deref()
    }

    /// 仅当用户在 `ApprovalConfirm` 卡片点击确认后由 Runtime 签发
    pub(crate) fn issue_approval_token(&self) -> String {
        let token = format!("appr_tok_{}", Uuid::new_v4().simple());
        if let Ok(mut set) = self.approval_tokens.lock() {
            set.insert(token.clone());
        }
        token
    }

    /// 一次性消费令牌（防止重放提交）
    pub(crate) fn consume_approval_token(&self, token: &str) -> bool {
        self.approval_tokens
            .lock()
            .is_ok_and(|mut set| set.remove(token))
    }
}

#[async_trait]
pub trait AgentTool: Send + Sync {
    fn spec(&self) -> ToolSpec;

    async fn execute(
        &self,
        tool_call_id: &str,
        args: Value,
        ctx: &ToolContext,
    ) -> Result<ToolOutcome, AgentError>;
}

/// 原子工具注册表（统一执行权限门禁）
#[derive(Default, Clone)]
pub struct ToolRegistry {
    tools: HashMap<String, Arc<dyn AgentTool>>,
}

impl std::fmt::Debug for ToolRegistry {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let mut names: Vec<&str> = self.tools.keys().map(String::as_str).collect();
        names.sort_unstable();
        f.debug_struct("ToolRegistry")
            .field("tools", &names)
            .finish()
    }
}

impl ToolRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn register(&mut self, tool: Arc<dyn AgentTool>) {
        let name = tool.spec().name;
        self.tools.insert(name, tool);
    }

    pub fn specs(&self) -> Vec<ToolSpec> {
        let mut list: Vec<ToolSpec> = self.tools.values().map(|t| t.spec()).collect();
        list.sort_by(|a, b| a.name.cmp(&b.name));
        list
    }

    pub async fn dispatch(
        &self,
        call: &ToolCall,
        ctx: &ToolContext,
    ) -> Result<ToolOutcome, AgentError> {
        let tool = self
            .tools
            .get(&call.name)
            .ok_or_else(|| AgentError::ToolNotFound(call.name.clone()))?;

        if tool.spec().permission == ToolPermission::ExternalWrite {
            let token = call
                .arguments
                .get("approval_card_token")
                .and_then(Value::as_str)
                .ok_or(AgentError::InvalidApprovalToken)?;
            if !ctx.consume_approval_token(token) {
                return Err(AgentError::InvalidApprovalToken);
            }
        }

        tool.execute(&call.id, call.arguments.clone(), ctx).await
    }
}
