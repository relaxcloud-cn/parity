use std::sync::Arc;

use serde::{Deserialize, Serialize};
use serde_json::json;
use uuid::Uuid;

use crate::agui::{AgUiCard, AgUiEvent, CardAction, CardType, EventSink};
use crate::error::AgentError;
use crate::llm::{LlmClient, Message};
use crate::tool::{ToolCall, ToolContext, ToolOutcome, ToolRegistry};

/// 单次会话的运行状态（可序列化落盘，实现关软件重开后恢复卡片交互）
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum RunStatus {
    Idle,
    Running,
    Suspended { pending_card: AgUiCard },
    Completed { final_message: String },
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
        }
    }
}

/// Agent-Native Single-Loop 运行时（支持 AG-UI 卡片挂起/恢复与审批令牌门禁）
pub struct AgentRuntime {
    llm: Arc<dyn LlmClient>,
    registry: ToolRegistry,
    ctx: ToolContext,
}

impl std::fmt::Debug for AgentRuntime {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("AgentRuntime")
            .field("registry", &self.registry)
            .finish_non_exhaustive()
    }
}

impl AgentRuntime {
    pub fn new(llm: Arc<dyn LlmClient>, registry: ToolRegistry) -> Self {
        Self {
            llm,
            registry,
            ctx: ToolContext::new(),
        }
    }

    pub async fn start_turn(
        &self,
        session: &mut AgentSession,
        user_input: impl Into<String>,
        sink: &dyn EventSink,
    ) -> Result<RunStatus, AgentError> {
        session.run_id = format!("run_{}", Uuid::new_v4().simple());
        session.step_count = 0;
        session.status = RunStatus::Running;
        session.messages.push(Message::user(user_input));

        sink.emit(AgUiEvent::RunStarted {
            run_id: session.run_id.clone(),
            thread_id: session.thread_id.clone(),
        });

        self.drive_loop(session, sink).await
    }

    pub async fn resume_with_card_action(
        &self,
        session: &mut AgentSession,
        action: CardAction,
        sink: &dyn EventSink,
    ) -> Result<RunStatus, AgentError> {
        let pending = match &session.status {
            RunStatus::Suspended { pending_card } => pending_card.clone(),
            _ => return Err(AgentError::SessionNotSuspended),
        };

        if pending.card_id != action.card_id {
            return Err(AgentError::CardMismatch {
                expected: pending.card_id,
                got: action.card_id,
            });
        }

        let approval_token = if pending.card_type == CardType::ApprovalConfirm
            && action.action == "approve_submit"
        {
            Some(self.ctx.issue_approval_token())
        } else {
            None
        };

        let tool_payload = json!({
            "card_id": action.card_id,
            "action": action.action,
            "payload": action.payload,
            "approval_card_token": approval_token,
        });

        session.messages.push(Message::tool_result(
            pending.tool_call_id,
            tool_payload.to_string(),
        ));
        session.status = RunStatus::Running;

        self.drive_loop(session, sink).await
    }

    async fn drive_loop(
        &self,
        session: &mut AgentSession,
        sink: &dyn EventSink,
    ) -> Result<RunStatus, AgentError> {
        let tool_specs = self.registry.specs();

        while session.step_count < session.max_steps {
            session.step_count += 1;
            let response = self.llm.complete(&session.messages, &tool_specs).await?;

            if let Some(text) = &response.content
                && !text.is_empty()
            {
                sink.emit(AgUiEvent::TextMessageContent {
                    message_id: format!("msg_{}", Uuid::new_v4().simple()),
                    delta: text.clone(),
                });
            }

            let assistant_text = response.content.unwrap_or_default();
            session.messages.push(Message::assistant(
                assistant_text.clone(),
                response.tool_calls.clone(),
            ));

            if response.tool_calls.is_empty() {
                session.status = RunStatus::Completed {
                    final_message: assistant_text,
                };
                sink.emit(AgUiEvent::RunFinished {
                    run_id: session.run_id.clone(),
                });
                return Ok(session.status.clone());
            }

            if let Some(card) = self
                .execute_tool_batch(session, &response.tool_calls, sink)
                .await?
            {
                session.status = RunStatus::Suspended { pending_card: card };
                return Ok(session.status.clone());
            }
        }

        let err = AgentError::MaxStepsExceeded(session.max_steps);
        sink.emit(AgUiEvent::RunError {
            run_id: session.run_id.clone(),
            message: err.to_string(),
        });
        Err(err)
    }

    async fn execute_tool_batch(
        &self,
        session: &mut AgentSession,
        calls: &[ToolCall],
        sink: &dyn EventSink,
    ) -> Result<Option<AgUiCard>, AgentError> {
        for call in calls {
            sink.emit(AgUiEvent::ToolCallStart {
                tool_call_id: call.id.clone(),
                tool_name: call.name.clone(),
            });
            sink.emit(AgUiEvent::ToolCallArgs {
                tool_call_id: call.id.clone(),
                args: call.arguments.clone(),
            });

            let outcome = match self.registry.dispatch(call, &self.ctx).await {
                Ok(out) => out,
                Err(err) => {
                    sink.emit(AgUiEvent::ToolCallEnd {
                        tool_call_id: call.id.clone(),
                    });
                    session.messages.push(Message::tool_result(
                        call.id.clone(),
                        json!({ "error": err.to_string() }).to_string(),
                    ));
                    continue;
                }
            };

            sink.emit(AgUiEvent::ToolCallEnd {
                tool_call_id: call.id.clone(),
            });

            match outcome {
                ToolOutcome::Completed(value) => {
                    session
                        .messages
                        .push(Message::tool_result(call.id.clone(), value.to_string()));
                }
                ToolOutcome::SuspendForCard(card) => {
                    sink.emit(AgUiEvent::InteractiveCard { card: card.clone() });
                    return Ok(Some(card));
                }
            }
        }
        Ok(None)
    }
}
