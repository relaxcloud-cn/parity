use std::collections::VecDeque;
use std::sync::{Arc, Mutex};

#[derive(Debug, Default)]
struct SteeringState {
    steering_queue: VecDeque<String>,
    follow_up_queue: VecDeque<String>,
    abort_reason: Option<String>,
}

/// 运行中实时纠偏、后续排队与安全中断控制器（对标 `pi/agent-loop` 双队列 + Abort 机制）
#[derive(Debug, Clone, Default)]
pub struct SteeringHandle {
    state: Arc<Mutex<SteeringState>>,
}

impl SteeringHandle {
    pub fn new() -> Self {
        Self::default()
    }

    /// 注入高优先级 Steering 指令：在当前工具批次结束后的下一个检查点立刻送入上下文
    pub fn steer(&self, message: impl Into<String>) {
        if let Ok(mut guard) = self.state.lock() {
            guard.steering_queue.push_back(message.into());
        }
    }

    /// 排队 Follow-Up 指令：仅当当前任务自然收尾（无更多 tool calls）后无缝衔接执行
    pub fn follow_up(&self, message: impl Into<String>) {
        if let Ok(mut guard) = self.state.lock() {
            guard.follow_up_queue.push_back(message.into());
        }
    }

    /// 请求优雅中断当前运行（会自动补齐已发出的 `tool_call` 的合成错误结果，保持会话可恢复）
    pub fn abort(&self, reason: impl Into<String>) {
        if let Ok(mut guard) = self.state.lock() {
            guard.abort_reason = Some(reason.into());
        }
    }

    /// 清除中断标记（供用户恢复被中断的会话前调用）
    pub fn reset_abort(&self) {
        if let Ok(mut guard) = self.state.lock() {
            guard.abort_reason = None;
        }
    }

    pub fn abort_reason(&self) -> Option<String> {
        self.state
            .lock()
            .ok()
            .and_then(|guard| guard.abort_reason.clone())
    }

    pub fn drain_steering(&self) -> Vec<String> {
        self.state
            .lock()
            .map(|mut guard| guard.steering_queue.drain(..).collect())
            .unwrap_or_default()
    }

    pub fn drain_follow_ups(&self) -> Vec<String> {
        self.state
            .lock()
            .map(|mut guard| guard.follow_up_queue.drain(..).collect())
            .unwrap_or_default()
    }
}
