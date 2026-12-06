use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::llm::TokenUsage;

/// 前端可点击 AG-UI 卡片类型（与 `docs/frontend-agui-design.md` 1:1 对齐）
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CardType {
    ProfileSetup,
    BatchKickoff,
    FeishuAuth,
    FxConfirm,
    DuplicateAlert,
    ClassifyConfirm,
    PrintPacket,
    ApprovalConfirm,
    HabitChangeProposal,
    SubstituteMatch,
}

/// 发射给前端渲染的交互卡片
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AgUiCard {
    pub card_id: String,
    pub tool_call_id: String,
    pub card_type: CardType,
    pub title: String,
    pub payload: Value,
}

/// 用户点击卡片按钮后回传给 Agent 的结构化决策
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CardAction {
    pub card_id: String,
    pub action: String,
    pub payload: Value,
}

/// 标准 AG-UI 事件流（Rust 后端经 Tauri Channel 推送给前端）
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "SCREAMING_SNAKE_CASE")]
pub enum AgUiEvent {
    RunStarted {
        run_id: String,
        thread_id: String,
    },
    RunFinished {
        run_id: String,
    },
    RunError {
        run_id: String,
        message: String,
    },
    TextMessageStart {
        message_id: String,
        role: String,
    },
    TextMessageContent {
        message_id: String,
        delta: String,
    },
    TextMessageEnd {
        message_id: String,
    },
    ToolCallStart {
        tool_call_id: String,
        tool_name: String,
    },
    ToolCallArgs {
        tool_call_id: String,
        args: Value,
    },
    ToolCallEnd {
        tool_call_id: String,
    },
    StateSnapshot {
        snapshot: Value,
    },
    UsageUpdate {
        run_id: String,
        step_usage: TokenUsage,
        session_usage: TokenUsage,
    },
    InteractiveCard {
        card: AgUiCard,
    },
}

/// AG-UI 事件接收端 Trait（Tauri 实现经 `ipc::Channel` 推送，测试用 `VecEventSink`）
pub trait EventSink: Send + Sync {
    fn emit(&self, event: AgUiEvent);
}

/// 内存事件收集器（供 CLI 调试与行为测试使用）
#[derive(Debug, Default)]
pub struct VecEventSink {
    events: Mutex<Vec<AgUiEvent>>,
}

impl VecEventSink {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn snapshot(&self) -> Vec<AgUiEvent> {
        self.events
            .lock()
            .map(|guard| guard.clone())
            .unwrap_or_default()
    }
}

impl EventSink for VecEventSink {
    fn emit(&self, event: AgUiEvent) {
        if let Ok(mut guard) = self.events.lock() {
            guard.push(event);
        }
    }
}
