use axum::Json;
use axum::extract::State;
use axum::response::Response;
use chrono::Utc;
use invoice_agent::agui::{AgUiEvent, CardAction, EventSink};
use invoice_agent::llm::Message;
use invoice_agent::runtime::{AgentSession, RunStatus};
use invoice_agent::tools::substitute_tools::execute_substitute_pair;
use serde_json::Value;

use crate::web::card_ledger::{apply_classify_card_decision, apply_duplicate_card_decision};

use crate::web::hub::{commit_session_after_run, make_hub_sink, sse_from_broadcast};
use crate::web::kickoff::build_kickoff_action_prompt;
use crate::web::server::ServerState;
use crate::web::session::save_profile_from_payload;
use crate::web::stream::{emit_state_snapshot, refresh_session_system_prompt};
use crate::web::usage::{begin_live_run, finish_live_run};

fn mark_card_resolved(timeline: &mut [Value], card_id: &str, label: &str) {
    if let Some(item) = timeline
        .iter_mut()
        .find(|v| v["kind"] == "card" && v["id"] == card_id)
    {
        item["state"] = Value::String("resolved".to_string());
        item["resolutionLabel"] = Value::String(label.to_string());
    }
}

fn handle_profile_card_save(
    state: &ServerState,
    session: &AgentSession,
    action: &CardAction,
    sink: &dyn EventSink,
) -> bool {
    match save_profile_from_payload(
        &action.payload,
        &state.cfg,
        &state.config_path,
        &state.ledger,
    ) {
        Ok(_) => {
            state.reload();
            emit_state_snapshot(state, &session.thread_id, sink);
            if !matches!(session.status, RunStatus::Suspended { .. }) {
                let msg_id = format!("msg_cfg_{}", Utc::now().timestamp_millis());
                sink.emit(AgUiEvent::TextMessageStart {
                    message_id: msg_id.clone(),
                    role: "assistant".to_string(),
                });
                sink.emit(AgUiEvent::TextMessageContent {
                    message_id: msg_id.clone(),
                    delta: "已保存您的报销身份、开票抬头与归类偏好。现在可以直接拖入本地发票/图片，或告诉我您要整理的报销周期。".to_string(),
                });
                sink.emit(AgUiEvent::TextMessageEnd { message_id: msg_id });
                sink.emit(AgUiEvent::RunFinished {
                    run_id: "run_profile_saved".to_string(),
                });
                return true;
            }
            false
        }
        Err(err) => {
            sink.emit(AgUiEvent::RunError {
                run_id: "run_cfg_err".to_string(),
                message: err,
            });
            true
        }
    }
}

async fn handle_kickoff_card_action(
    state: &ServerState,
    session: &mut AgentSession,
    action_name: &str,
    maybe_prompt: Option<String>,
    sink: &dyn EventSink,
) -> &'static str {
    let Some(kickoff_prompt) = maybe_prompt else {
        if action_name == "start_batch_kickoff" {
            let msg_id = format!("msg_local_{}", Utc::now().timestamp_millis());
            sink.emit(AgUiEvent::TextMessageStart {
                message_id: msg_id.clone(),
                role: "assistant".to_string(),
            });
            sink.emit(AgUiEvent::TextMessageContent {
                message_id: msg_id.clone(),
                delta: "好的，本批次仅处理本地上传文件。你可以直接把 PDF、OFD 或发票/收据照片拖进对话区，或点击输入框左下角上传 / 粘贴截图。".to_string(),
            });
            sink.emit(AgUiEvent::TextMessageEnd { message_id: msg_id });
        }
        sink.emit(AgUiEvent::RunFinished {
            run_id: "run_kickoff_ready".to_string(),
        });
        return "completed";
    };

    let Some(runtime) = state.runtime.read().ok().and_then(|g| g.clone()) else {
        sink.emit(AgUiEvent::RunFinished {
            run_id: "run_no_key".to_string(),
        });
        return "no_key";
    };

    session.refresh_system_prompt(state.build_current_system_prompt());
    let res = runtime.start_turn(session, kickoff_prompt, sink).await;
    emit_state_snapshot(state, &session.thread_id, sink);
    if let Err(err) = res {
        sink.emit(AgUiEvent::RunError {
            run_id: "run_error".to_string(),
            message: err.to_string(),
        });
        return "error";
    }
    "completed"
}

fn handle_substitute_pair_confirm(
    state: &ServerState,
    session: &mut AgentSession,
    action: &CardAction,
    sink: &dyn EventSink,
) -> bool {
    let result = state
        .ledger
        .lock()
        .map_err(|_| "账本锁异常".to_string())
        .and_then(|g| {
            execute_substitute_pair(&g, action.payload.clone()).map_err(|e| e.to_string())
        });

    let summary_text = match result {
        Ok(ref val) => {
            let reimburse = val["total_reimburse_yuan"].as_str().unwrap_or("0.00");
            let face = val["total_face_yuan"].as_str().unwrap_or("0.00");
            let desc = val["reimburse_description"].as_str().unwrap_or("");
            let mode = if val["amount_mode"].as_str() == Some("ticket_face") {
                "按替票票面"
            } else {
                "按原实付金额"
            };
            format!(
                "已完成替票冲抵绑定：\n- 报销金额：**¥{reimburse}**（{mode}；替票票面 ¥{face}）\n- 报销事由：{desc}\n\n原无票支出已标记为已配替票，不会重复计入贴票单汇总。"
            )
        }
        Err(ref err) => format!("替票冲抵未能完成：{err}"),
    };

    if let RunStatus::Suspended { pending_card } = &session.status {
        let tool_content = serde_json::to_string(&action.payload).unwrap_or_default();
        session.messages.push(Message::tool_result(
            &pending_card.tool_call_id,
            tool_content,
        ));
        session
            .messages
            .push(Message::assistant(&summary_text, Vec::new()));
        session.status = RunStatus::Idle;
    }

    let msg_id = format!("sub_pair_{}", Utc::now().timestamp_millis());
    sink.emit(AgUiEvent::TextMessageStart {
        message_id: msg_id.clone(),
        role: "assistant".to_string(),
    });
    sink.emit(AgUiEvent::TextMessageContent {
        message_id: msg_id.clone(),
        delta: summary_text,
    });
    sink.emit(AgUiEvent::TextMessageEnd { message_id: msg_id });
    emit_state_snapshot(state, &session.thread_id, sink);
    sink.emit(AgUiEvent::RunFinished {
        run_id: "run_substitute_pair".to_string(),
    });
    true
}

fn resolve_card_action_label(
    state: &ServerState,
    action: &CardAction,
    kickoff_action: Option<&(String, Option<String>)>,
) -> String {
    if let Some((k_label, _)) = kickoff_action {
        return k_label.clone();
    }
    match action.action.as_str() {
        "save_profile_config" => "已保存报销档案与偏好".to_string(),
        "feishu_authorized" => {
            state.reload();
            "飞书授权成功 · 继续同步".to_string()
        }
        "skip_feishu_auth" => "已改为本地上传票据".to_string(),
        _ => "已确认处理".to_string(),
    }
}

async fn resume_runtime_card_action(
    state: &ServerState,
    session: &mut invoice_agent::runtime::AgentSession,
    mut action: CardAction,
    thread_id: &str,
    sink: &crate::web::hub::LiveRecordingSink,
) -> &'static str {
    let Some(runtime) = state.runtime.read().ok().and_then(|g| g.clone()) else {
        return "completed";
    };
    session.max_steps = session.max_steps.max(crate::agents::MAIN_AGENT_MAX_STEPS);
    let local_applied = apply_duplicate_card_decision(state, &mut action)
        || apply_classify_card_decision(state, &mut action);
    if local_applied {
        emit_state_snapshot(state, thread_id, sink);
    }
    session.refresh_system_prompt(state.build_current_system_prompt());
    let res = runtime.resume_with_card_action(session, action, sink).await;
    emit_state_snapshot(state, thread_id, sink);
    if let Err(err) = res {
        let benign =
            local_applied && matches!(err, invoice_agent::error::AgentError::SessionNotSuspended);
        if !benign {
            if !matches!(err, invoice_agent::error::AgentError::MaxStepsExceeded(_)) {
                sink.emit(AgUiEvent::RunError {
                    run_id: "run_error".to_string(),
                    message: err.to_string(),
                });
            }
            return "error";
        }
    }
    "completed"
}

pub async fn post_card_action(
    State(state): State<ServerState>,
    Json(action): Json<CardAction>,
) -> Response {
    let kickoff_action = build_kickoff_action_prompt(&action);
    let label = resolve_card_action_label(&state, &action, kickoff_action.as_ref());

    let (title, created_at, mut session, timeline) = {
        let mut active = state.active.lock().await;
        mark_card_resolved(&mut active.timeline, &action.card_id, &label);
        (
            active.title.clone(),
            active.created_at,
            active.session.clone(),
            active.timeline.clone(),
        )
    };
    let thread_id = session.thread_id.clone();
    let rx = state.run_hub.begin(&thread_id);

    tokio::spawn(async move {
        refresh_session_system_prompt(&state, &mut session);
        state.steering.reset_abort();
        let started_at =
            begin_live_run(&state.live_run, &thread_id, &state.current_model(), &label);
        let sink = make_hub_sink(&state, &thread_id, timeline);
        let mut run_status = "completed";

        let mut handled = action.action == "save_profile_config"
            && handle_profile_card_save(&state, &session, &action, &sink);

        if !handled && action.action == "confirm_substitute_pair" {
            handled = handle_substitute_pair_confirm(&state, &mut session, &action, &sink);
        }

        if !handled
            && !matches!(session.status, RunStatus::Suspended { .. })
            && let Some((_, maybe_prompt)) = kickoff_action
        {
            handled = true;
            run_status = handle_kickoff_card_action(
                &state,
                &mut session,
                &action.action,
                maybe_prompt,
                &sink,
            )
            .await;
        }

        if !handled
            && action.action == "confirm_approval"
            && !matches!(session.status, RunStatus::Suspended { .. })
        {
            handled = true;
            emit_state_snapshot(&state, &thread_id, &sink);
        }

        if !handled {
            run_status =
                resume_runtime_card_action(&state, &mut session, action, &thread_id, &sink).await;
        }
        finish_live_run(&state.live_run, &state.ledger, run_status, started_at);
        commit_session_after_run(
            &state,
            &title,
            created_at,
            session,
            sink.inner.into_timeline(),
        )
        .await;
    });
    sse_from_broadcast(Vec::new(), rx, false)
}
