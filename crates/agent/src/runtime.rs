use std::sync::Arc;
use std::time::Instant;

use serde_json::json;
use uuid::Uuid;

use crate::agui::{AgUiCard, AgUiEvent, CardAction, CardType, EventSink};
use crate::compaction::{CompactionConfig, compact_if_needed};
use crate::error::AgentError;
use crate::llm::{LlmClient, Message};
pub use crate::session::{AgentSession, RunStatus};
use crate::steering::SteeringHandle;
use crate::telemetry::TelemetrySink;
use crate::tool::{ToolCall, ToolContext, ToolOutcome, ToolRegistry};
use crate::truncate::ArtifactStore;

enum BatchOutcome {
    Continue,
    Suspend(AgUiCard),
    Aborted(String),
}

/// Agent-Native Single-Loop 运行时（支持 AG-UI 卡片挂起/恢复、审批门禁、大输出落盘、上下文压缩、Steering 与 `CrowdStrike` 日志）
pub struct AgentRuntime {
    llm: Arc<dyn LlmClient>,
    registry: ToolRegistry,
    ctx: ToolContext,
    telemetry: Option<Arc<TelemetrySink>>,
    artifact_store: Option<Arc<ArtifactStore>>,
    compaction: CompactionConfig,
    steering: Option<SteeringHandle>,
}

impl std::fmt::Debug for AgentRuntime {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("AgentRuntime")
            .field("registry", &self.registry)
            .finish_non_exhaustive()
    }
}

fn elapsed_ms(start: Instant) -> u64 {
    u64::try_from(start.elapsed().as_millis()).unwrap_or(u64::MAX)
}

impl AgentRuntime {
    pub fn new(llm: Arc<dyn LlmClient>, registry: ToolRegistry) -> Self {
        Self {
            llm,
            registry,
            ctx: ToolContext::new(),
            telemetry: None,
            artifact_store: None,
            compaction: CompactionConfig::default(),
            steering: None,
        }
    }

    #[must_use]
    pub fn with_telemetry(mut self, telemetry: Arc<TelemetrySink>) -> Self {
        self.telemetry = Some(telemetry);
        self
    }

    #[must_use]
    pub fn with_artifact_store(mut self, store: Arc<ArtifactStore>) -> Self {
        self.artifact_store = Some(store);
        self
    }

    #[must_use]
    pub fn with_compaction(mut self, compaction: CompactionConfig) -> Self {
        self.compaction = compaction;
        self
    }

    #[must_use]
    pub fn with_steering(mut self, steering: SteeringHandle) -> Self {
        self.steering = Some(steering);
        self
    }

    /// 供旁路后台子智能体复用底层 LLM 客户端（不共享主会话上下文）
    pub fn llm_client(&self) -> Arc<dyn LlmClient> {
        Arc::clone(&self.llm)
    }

    pub async fn start_turn(
        &self,
        session: &mut AgentSession,
        user_input: impl Into<String>,
        sink: &dyn EventSink,
    ) -> Result<RunStatus, AgentError> {
        self.start_turn_with_images(session, user_input, Vec::new(), sink)
            .await
    }

    pub async fn start_turn_with_images(
        &self,
        session: &mut AgentSession,
        user_input: impl Into<String>,
        image_paths: Vec<String>,
        sink: &dyn EventSink,
    ) -> Result<RunStatus, AgentError> {
        let input = user_input.into();
        // 若上一轮因交互卡片挂起但用户选择直接发新消息，先补齐合成的 tool_result 以保持消息协议完整
        if let RunStatus::Suspended { pending_card } = &session.status {
            let synthetic = json!({
                "card_id": pending_card.card_id,
                "status": "superseded_by_user_message",
                "note": "用户未点击卡片，而是直接发送了新的对话消息，请优先回应用户最新意图。"
            });
            session.messages.push(Message::tool_result(
                pending_card.tool_call_id.clone(),
                synthetic.to_string(),
            ));
        }
        session.run_id = format!("run_{}", Uuid::new_v4().simple());
        session.step_count = 0;
        session.status = RunStatus::Running;
        session
            .messages
            .push(Message::user_with_images(input.clone(), image_paths));

        if let Some(t) = &self.telemetry {
            t.log_run_start(session.trace_meta(), &input, session.max_steps);
        }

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

        if let Some(t) = &self.telemetry {
            t.record_trace(
                session.trace_meta(),
                "card_resume",
                &json!({
                    "card_id": action.card_id,
                    "action": action.action,
                    "issued_approval_token": approval_token.is_some(),
                }),
            );
        }

        let next_step = if pending.card_type == CardType::FeishuAuth
            && action.action == "feishu_authorized"
        {
            Some(
                "飞书授权已刷新并立即生效，邮箱与审批工具已动态挂载到当前会话，请立刻调用对应飞书工具（如 mail_search / mail_read）继续原任务，不要再向用户重复询问。",
            )
        } else {
            None
        };

        let tool_payload = json!({
            "card_id": action.card_id,
            "action": action.action,
            "payload": action.payload,
            "approval_card_token": approval_token,
            "next_step": next_step,
        });
        session.messages.push(Message::tool_result(
            pending.tool_call_id,
            tool_payload.to_string(),
        ));
        session.status = RunStatus::Running;

        self.drive_loop(session, sink).await
    }

    fn finish_aborted(
        &self,
        session: &mut AgentSession,
        reason: &str,
        sink: &dyn EventSink,
    ) -> RunStatus {
        session.status = RunStatus::Aborted {
            reason: reason.to_string(),
        };
        if let Some(t) = &self.telemetry {
            t.log_agent_event(
                session.trace_meta(),
                "run_aborted",
                "aborted",
                &json!({ "reason": reason }),
                "agent run aborted cleanly",
            );
        }
        sink.emit(AgUiEvent::RunFinished {
            run_id: session.run_id.clone(),
        });
        session.status.clone()
    }

    async fn apply_compaction(&self, session: &mut AgentSession) -> Result<(), AgentError> {
        let report =
            compact_if_needed(&mut session.messages, self.llm.as_ref(), self.compaction).await?;
        if (report.micro_compacted_tools > 0 || report.llm_compacted)
            && let Some(t) = &self.telemetry
        {
            t.log_agent_event(
                session.trace_meta(),
                "compaction_triggered",
                "success",
                &json!({
                    "micro_compacted_tools": report.micro_compacted_tools,
                    "llm_compacted": report.llm_compacted,
                    "tokens_before": report.tokens_before,
                    "tokens_after": report.tokens_after,
                    "dropped_messages": report.dropped_messages,
                }),
                "context compaction applied",
            );
        }
        Ok(())
    }

    fn inject_queue(&self, session: &mut AgentSession, messages: &[String], action: &str) -> bool {
        if messages.is_empty() {
            return false;
        }
        for text in messages {
            session.messages.push(Message::user(text.clone()));
        }
        if let Some(t) = &self.telemetry {
            t.log_agent_event(
                session.trace_meta(),
                action,
                "injected",
                &json!({ "count": messages.len(), "messages": messages }),
                "queued user messages injected",
            );
        }
        true
    }

    async fn stream_llm_step(
        &self,
        session: &mut AgentSession,
        tool_specs: &[crate::tool::ToolSpec],
        sink: &dyn EventSink,
    ) -> Result<crate::llm::LlmResponse, AgentError> {
        let llm_start = Instant::now();
        let message_id = format!("msg_{}", Uuid::new_v4().simple());
        let mut started = false;
        let response = self
            .llm
            .complete_stream(&session.messages, tool_specs, &mut |delta| {
                if delta.is_empty() {
                    return;
                }
                if !started {
                    started = true;
                    sink.emit(AgUiEvent::TextMessageStart {
                        message_id: message_id.clone(),
                        role: "assistant".to_string(),
                    });
                }
                sink.emit(AgUiEvent::TextMessageContent {
                    message_id: message_id.clone(),
                    delta: delta.to_string(),
                });
            })
            .await?;
        if started {
            sink.emit(AgUiEvent::TextMessageEnd { message_id });
        }
        if let Some(step_usage) = response.usage {
            session.usage.add_assign(step_usage);
            sink.emit(AgUiEvent::UsageUpdate {
                run_id: session.run_id.clone(),
                step_usage,
                session_usage: session.usage,
            });
        }
        if let Some(t) = &self.telemetry {
            t.log_llm_step(
                session.trace_meta(),
                elapsed_ms(llm_start),
                response.content.as_deref(),
                &response.tool_calls,
            );
        }
        Ok(response)
    }

    async fn drive_loop(
        &self,
        session: &mut AgentSession,
        sink: &dyn EventSink,
    ) -> Result<RunStatus, AgentError> {
        let tool_specs = self.registry.specs();

        while session.step_count < session.max_steps {
            if let Some(reason) = self
                .steering
                .as_ref()
                .and_then(SteeringHandle::abort_reason)
            {
                return Ok(self.finish_aborted(session, &reason, sink));
            }
            self.apply_compaction(session).await?;

            session.step_count += 1;
            let response = self.stream_llm_step(session, &tool_specs, sink).await?;

            let assistant_text = response.content.unwrap_or_default();
            session.messages.push(Message::assistant(
                assistant_text.clone(),
                response.tool_calls.clone(),
            ));

            if response.tool_calls.is_empty() {
                if let Some(st) = &self.steering
                    && self.inject_queue(session, &st.drain_follow_ups(), "follow_up_injected")
                {
                    continue;
                }
                session.status = RunStatus::Completed {
                    final_message: assistant_text,
                };
                if let Some(t) = &self.telemetry {
                    t.log_run_end(session.trace_meta(), "completed");
                }
                sink.emit(AgUiEvent::RunFinished {
                    run_id: session.run_id.clone(),
                });
                return Ok(session.status.clone());
            }

            match self
                .execute_tool_batch(session, &response.tool_calls, sink)
                .await?
            {
                BatchOutcome::Suspend(card) => {
                    session.status = RunStatus::Suspended { pending_card: card };
                    return Ok(session.status.clone());
                }
                BatchOutcome::Aborted(reason) => {
                    return Ok(self.finish_aborted(session, &reason, sink));
                }
                BatchOutcome::Continue => {
                    if let Some(st) = &self.steering {
                        self.inject_queue(session, &st.drain_steering(), "steering_injected");
                    }
                }
            }
        }

        let err = AgentError::MaxStepsExceeded(session.max_steps);
        if let Some(t) = &self.telemetry {
            t.log_run_error(session.trace_meta(), "MAX_STEPS", &err.to_string());
        }
        sink.emit(AgUiEvent::RunError {
            run_id: session.run_id.clone(),
            message: err.to_string(),
        });
        Err(err)
    }

    fn format_tool_output(
        &self,
        session: &AgentSession,
        call: &ToolCall,
        value: &serde_json::Value,
    ) -> String {
        let Some(store) = &self.artifact_store else {
            return value.to_string();
        };
        let (text, offloaded_id) =
            store.offload_if_needed(&session.run_id, &call.id, &call.name, value);
        if let Some(art_id) = offloaded_id
            && let Some(t) = &self.telemetry
        {
            t.log_agent_event(
                session.trace_meta(),
                "artifact_offloaded",
                "truncated",
                &json!({ "tool": call.name, "artifact_id": art_id }),
                "large tool output offloaded to artifact store",
            );
        }
        text
    }

    async fn execute_tool_batch(
        &self,
        session: &mut AgentSession,
        calls: &[ToolCall],
        sink: &dyn EventSink,
    ) -> Result<BatchOutcome, AgentError> {
        for (idx, call) in calls.iter().enumerate() {
            if let Some(reason) = self
                .steering
                .as_ref()
                .and_then(SteeringHandle::abort_reason)
            {
                for skipped in &calls[idx..] {
                    session.messages.push(Message::tool_result(
                        skipped.id.clone(),
                        json!({ "aborted": true, "reason": reason }).to_string(),
                    ));
                }
                return Ok(BatchOutcome::Aborted(reason));
            }

            sink.emit(AgUiEvent::ToolCallStart {
                tool_call_id: call.id.clone(),
                tool_name: call.name.clone(),
            });
            sink.emit(AgUiEvent::ToolCallArgs {
                tool_call_id: call.id.clone(),
                args: call.arguments.clone(),
            });

            let t0 = Instant::now();
            let call_ctx = self.ctx.with_batch_id(session.thread_id.clone());
            let outcome = self.registry.dispatch(call, &call_ctx).await;
            let dur_ms = elapsed_ms(t0);
            sink.emit(AgUiEvent::ToolCallEnd {
                tool_call_id: call.id.clone(),
            });

            match outcome {
                Ok(ToolOutcome::Completed(value)) => {
                    if let Some(t) = &self.telemetry {
                        t.log_tool_ok(session.trace_meta(), call, dur_ms, "completed", &value);
                    }
                    let rendered = self.format_tool_output(session, call, &value);
                    session
                        .messages
                        .push(Message::tool_result(call.id.clone(), rendered));
                }
                Ok(ToolOutcome::SuspendForCard(card)) => {
                    if let Some(t) = &self.telemetry {
                        t.log_tool_ok(
                            session.trace_meta(),
                            call,
                            dur_ms,
                            "suspend_for_card",
                            &json!({ "card_id": card.card_id, "card_type": card.card_type }),
                        );
                    }
                    sink.emit(AgUiEvent::InteractiveCard { card: card.clone() });
                    return Ok(BatchOutcome::Suspend(card));
                }
                Err(err) => {
                    if let Some(t) = &self.telemetry {
                        t.log_tool_err(session.trace_meta(), call, dur_ms, &err);
                    }
                    session.messages.push(Message::tool_result(
                        call.id.clone(),
                        json!({ "error": err.to_string() }).to_string(),
                    ));
                }
            }
        }
        Ok(BatchOutcome::Continue)
    }
}
