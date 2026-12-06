use axum::Json;
use axum::extract::State;
use axum::response::Response;
use chrono::Utc;
use invoice_agent::agui::{AgUiEvent, CardAction, EventSink};
use invoice_agent::runtime::{AgentSession, RunStatus};
use serde_json::Value;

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

pub async fn post_card_action(
    State(state): State<ServerState>,
    Json(action): Json<CardAction>,
) -> Response {
    let kickoff_action = build_kickoff_action_prompt(&action);
    let label = if let Some((ref k_label, _)) = kickoff_action {
        k_label.clone()
    } else if action.action == "save_profile_config" {
        "已保存报销档案与偏好".to_string()
    } else if action.action == "feishu_authorized" {
        state.reload();
        "飞书授权成功 · 继续同步".to_string()
    } else if action.action == "skip_feishu_auth" {
        "已改为本地上传票据".to_string()
    } else {
        "已确认处理".to_string()
    };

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

        if !handled && let Some(runtime) = state.runtime.read().ok().and_then(|g| g.clone()) {
            session.refresh_system_prompt(state.build_current_system_prompt());
            let res = runtime
                .resume_with_card_action(&mut session, action, &sink)
                .await;
            emit_state_snapshot(&state, &thread_id, &sink);
            if let Err(err) = res {
                run_status = "error";
                sink.emit(AgUiEvent::RunError {
                    run_id: "run_error".to_string(),
                    message: err.to_string(),
                });
            }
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
