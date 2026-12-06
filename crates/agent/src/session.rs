use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::agui::AgUiCard;
use crate::llm::{Message, TokenUsage};
use crate::telemetry::TraceMeta;

/// 单次会话的运行状态（可序列化落盘，实现关软件重开后恢复卡片交互或中断续跑）
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum RunStatus {
    Idle,
    Running,
    Suspended { pending_card: AgUiCard },
    Completed { final_message: String },
    Aborted { reason: String },
}

/// 可持久化的 Agent 会话状态
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentSession {
    pub thread_id: String,
    pub run_id: String,
    pub messages: Vec<Message>,
    pub status: RunStatus,
    pub step_count: usize,
    pub max_steps: usize,
    #[serde(default)]
    pub usage: TokenUsage,
}

impl AgentSession {
    pub fn new(system_prompt: impl Into<String>, max_steps: usize) -> Self {
        Self {
            thread_id: format!("thread_{}", Uuid::new_v4().simple()),
            run_id: format!("run_{}", Uuid::new_v4().simple()),
            messages: vec![Message::system(system_prompt)],
            status: RunStatus::Idle,
            step_count: 0,
            max_steps,
            usage: TokenUsage::default(),
        }
    }

    /// 热刷新当前会话的 System Prompt（例如对话中完成飞书授权后，动态反映新挂载的工具与能力）
    pub fn refresh_system_prompt(&mut self, system_prompt: impl Into<String>) {
        let updated = Message::system(system_prompt);
        if self
            .messages
            .first()
            .is_some_and(|m| matches!(m.role, crate::llm::Role::System))
        {
            self.messages[0] = updated;
        } else {
            self.messages.insert(0, updated);
        }
    }

    pub(crate) fn trace_meta(&self) -> TraceMeta<'_> {
        TraceMeta {
            run_id: &self.run_id,
            thread_id: &self.thread_id,
            step: self.step_count,
        }
    }
}
