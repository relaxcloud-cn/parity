use std::sync::Arc;
use std::time::Instant;

use serde_json::json;
use tokio::task::JoinSet;

use crate::agui::{AgUiCard, AgUiEvent, EventSink};
use crate::error::AgentError;
use crate::llm::Message;
use crate::session::AgentSession;
use crate::steering::SteeringHandle;
use crate::telemetry::TelemetrySink;
use crate::tool::{ToolCall, ToolContext, ToolOutcome, ToolRegistry};
use crate::truncate::ArtifactStore;

pub(crate) enum BatchOutcome {
    Continue,
    Suspend(AgUiCard),
    Aborted(String),
}

pub(crate) struct BatchExecutor<'a> {
    pub registry: &'a ToolRegistry,
    pub ctx: &'a ToolContext,
    pub telemetry: Option<&'a Arc<TelemetrySink>>,
    pub artifact_store: Option<&'a Arc<ArtifactStore>>,
    pub steering: Option<&'a SteeringHandle>,
}

fn elapsed_ms(start: Instant) -> u64 {
    u64::try_from(start.elapsed().as_millis()).unwrap_or(u64::MAX)
}

fn can_run_parallel(calls: &[ToolCall]) -> bool {
    calls.len() > 1
        && calls.iter().all(|c| {
            matches!(
                c.name.as_str(),
                "inspect_file"
                    | "ocr_image"
                    | "fetch_url"
                    | "mail_list_accounts"
                    | "mail_search"
                    | "mail_read"
                    | "ledger_query"
                    | "approval_history_query"
                    | "approval_template_inspect"
                    | "dedup_check"
                    | "fx_convert"
                    | "web_search"
                    | "read_artifact"
                    | "load_skill"
                    | "config_get"
            )
        })
}

impl BatchExecutor<'_> {
    fn format_tool_output(
        &self,
        session: &AgentSession,
        call: &ToolCall,
        value: &serde_json::Value,
    ) -> String {
        let Some(store) = self.artifact_store else {
            return value.to_string();
        };
        let (text, offloaded_id) =
            store.offload_if_needed(&session.run_id, &call.id, &call.name, value);
        if let Some(art_id) = offloaded_id
            && let Some(t) = self.telemetry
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

    fn apply_outcome(
        &self,
        session: &mut AgentSession,
        call: &ToolCall,
        outcome: Result<ToolOutcome, AgentError>,
        dur_ms: u64,
        sink: &dyn EventSink,
    ) -> Option<AgUiCard> {
        match outcome {
            Ok(ToolOutcome::Completed(value)) => {
                if let Some(t) = self.telemetry {
                    t.log_tool_ok(session.trace_meta(), call, dur_ms, "completed", &value);
                }
                let rendered = self.format_tool_output(session, call, &value);
                session
                    .messages
                    .push(Message::tool_result(call.id.clone(), rendered));
                None
            }
            Ok(ToolOutcome::SuspendForCard(card)) => {
                if let Some(t) = self.telemetry {
                    t.log_tool_ok(
                        session.trace_meta(),
                        call,
                        dur_ms,
                        "suspend_for_card",
                        &json!({ "card_id": card.card_id, "card_type": card.card_type }),
                    );
                }
                sink.emit(AgUiEvent::InteractiveCard { card: card.clone() });
                Some(card)
            }
            Err(err) => {
                if let Some(t) = self.telemetry {
                    t.log_tool_err(session.trace_meta(), call, dur_ms, &err);
                }
                session.messages.push(Message::tool_result(
                    call.id.clone(),
                    json!({ "error": err.to_string() }).to_string(),
                ));
                None
            }
        }
    }

    async fn execute_parallel(
        &self,
        session: &mut AgentSession,
        calls: &[ToolCall],
        sink: &dyn EventSink,
    ) -> BatchOutcome {
        for call in calls {
            sink.emit(AgUiEvent::ToolCallStart {
                tool_call_id: call.id.clone(),
                tool_name: call.name.clone(),
            });
            sink.emit(AgUiEvent::ToolCallArgs {
                tool_call_id: call.id.clone(),
                args: call.arguments.clone(),
            });
        }

        let mut join_set = JoinSet::new();
        for (idx, call) in calls.iter().cloned().enumerate() {
            let reg = self.registry.clone();
            let call_ctx = self.ctx.with_batch_id(session.thread_id.clone());
            join_set.spawn(async move {
                let t0 = Instant::now();
                let outcome = reg.dispatch(&call, &call_ctx).await;
                (idx, outcome, elapsed_ms(t0))
            });
        }

        let mut results: Vec<Option<(Result<ToolOutcome, AgentError>, u64)>> =
            (0..calls.len()).map(|_| None).collect();
        while let Some(joined) = join_set.join_next().await {
            if let Ok((idx, outcome, dur_ms)) = joined {
                sink.emit(AgUiEvent::ToolCallEnd {
                    tool_call_id: calls[idx].id.clone(),
                });
                results[idx] = Some((outcome, dur_ms));
            }
        }

        for (call, item) in calls.iter().zip(results) {
            let (outcome, dur_ms) = item.unwrap_or_else(|| {
                (
                    Err(AgentError::ToolExecution {
                        tool: call.name.clone(),
                        message: "parallel tool task panicked".to_string(),
                    }),
                    0,
                )
            });
            if let Some(card) = self.apply_outcome(session, call, outcome, dur_ms, sink) {
                return BatchOutcome::Suspend(card);
            }
        }
        BatchOutcome::Continue
    }

    pub(crate) async fn execute_batch(
        &self,
        session: &mut AgentSession,
        calls: &[ToolCall],
        sink: &dyn EventSink,
    ) -> BatchOutcome {
        if let Some(reason) = self.steering.and_then(SteeringHandle::abort_reason) {
            for skipped in calls {
                session.messages.push(Message::tool_result(
                    skipped.id.clone(),
                    json!({ "aborted": true, "reason": reason }).to_string(),
                ));
            }
            return BatchOutcome::Aborted(reason);
        }

        if can_run_parallel(calls) {
            return self.execute_parallel(session, calls, sink).await;
        }

        for (idx, call) in calls.iter().enumerate() {
            if let Some(reason) = self.steering.and_then(SteeringHandle::abort_reason) {
                for skipped in &calls[idx..] {
                    session.messages.push(Message::tool_result(
                        skipped.id.clone(),
                        json!({ "aborted": true, "reason": reason }).to_string(),
                    ));
                }
                return BatchOutcome::Aborted(reason);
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

            if let Some(card) = self.apply_outcome(session, call, outcome, dur_ms, sink) {
                return BatchOutcome::Suspend(card);
            }
        }
        BatchOutcome::Continue
    }
}
