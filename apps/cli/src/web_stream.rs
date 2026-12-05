use std::collections::HashMap;
use std::path::Path;
use std::sync::{Arc, Mutex};

use axum::Json;
use axum::body::Body;
use axum::extract::State;
use axum::http::{HeaderValue, header};
use axum::response::Response;
use chrono::Utc;
use invoice_agent::agui::{AgUiEvent, CardAction, EventSink};
use invoice_agent::openai::{OpenAiCompatibleLlm, OpenAiConfig};
use invoice_agent::runtime::{AgentRuntime, RunStatus};
use invoice_agent::steering::SteeringHandle;
use invoice_agent::telemetry::TelemetrySink;
use invoice_agent::tool::ToolRegistry;
use invoice_agent::tools::{register_builtin_tools, register_config_tools};
use invoice_agent::truncate::ArtifactStore;
use invoice_core::db::Ledger;
use invoice_core::model::AppConfig;
use serde::Deserialize;
use serde_json::{Value, json};
use tokio::sync::mpsc;
use tokio_stream::StreamExt;
use tokio_stream::wrappers::UnboundedReceiverStream;

use crate::feishu_cli::{build_feishu_connectors, env_or_dotenv};
use crate::settings_store::DesktopStatus;
use crate::web_server::{ActiveSessionState, ServerState};
use crate::web_session::{
    RecordingSink, list_print_artifacts, persist_session, save_profile_from_payload,
    snapshot_invoices, snapshot_memories,
};
use crate::web_usage::{begin_live_run, finish_live_run, update_live_run_from_event};

struct LiveRecordingSink {
    inner: RecordingSink,
    live_run: std::sync::Arc<std::sync::Mutex<crate::web_usage::LiveRunSnapshot>>,
}

impl EventSink for LiveRecordingSink {
    fn emit(&self, event: AgUiEvent) {
        update_live_run_from_event(&self.live_run, &event);
        self.inner.emit(event);
    }
}

#[allow(clippy::too_many_arguments)]
pub fn build_runtime_and_status(
    dotenv: &HashMap<String, String>,
    cfg: &AppConfig,
    ledger: &Arc<Mutex<Ledger>>,
    config_path: &Path,
    feishu_token_path: &Path,
    output_dir: &Path,
    db_path_str: &str,
    steering: SteeringHandle,
) -> (Option<Arc<AgentRuntime>>, DesktopStatus) {
    let (mail_src, appr_prov) = build_feishu_connectors(dotenv, feishu_token_path, cfg);
    let has_feishu_mail = mail_src.is_some();
    let has_feishu_approval = appr_prov.is_some();

    let runtime = env_or_dotenv(dotenv, "OPENAI_API_KEY").map(|api_key| {
        let api_base = env_or_dotenv(dotenv, "OPENAI_API_BASE")
            .unwrap_or_else(|| "https://api.openai.com/v1".to_string());
        let model =
            env_or_dotenv(dotenv, "OPENAI_MODEL").unwrap_or_else(|| "gpt-4o-mini".to_string());
        let llm = Arc::new(OpenAiCompatibleLlm::new(OpenAiConfig {
            api_base,
            api_key,
            model,
        }));
        let mut registry = ToolRegistry::new();
        register_builtin_tools(
            &mut registry,
            Arc::clone(ledger),
            cfg,
            output_dir.to_path_buf(),
            mail_src,
            appr_prov,
        );
        register_config_tools(
            &mut registry,
            Arc::clone(ledger),
            Arc::new(Mutex::new(cfg.clone())),
            config_path.to_path_buf(),
        );
        let telemetry = Arc::new(TelemetrySink::new(
            "data/logs/invoice-agent.jsonl",
            "data/traces",
        ));
        Arc::new(
            AgentRuntime::new(llm, registry)
                .with_telemetry(telemetry)
                .with_artifact_store(Arc::new(ArtifactStore::new("data/artifacts")))
                .with_steering(steering),
        )
    });

    let status = DesktopStatus {
        has_llm: runtime.is_some(),
        has_feishu_mail,
        has_feishu_approval,
        db_path: db_path_str.to_string(),
    };
    (runtime, status)
}

#[derive(Debug, Deserialize)]
pub struct TurnRequest {
    pub prompt: String,
}

#[derive(Debug, Deserialize)]
pub struct SteerRequest {
    pub message: String,
    #[serde(default)]
    pub mode: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
pub struct AbortRequest {
    #[serde(default)]
    pub reason: Option<String>,
}

pub async fn post_turn_steer(
    State(state): State<ServerState>,
    Json(req): Json<SteerRequest>,
) -> Json<Value> {
    let trimmed = req.message.trim();
    if trimmed.is_empty() {
        return Json(json!({ "ok": false, "error": "empty message" }));
    }
    let is_follow_up = req.mode.as_deref() == Some("follow_up");
    if is_follow_up {
        state.steering.follow_up(trimmed);
    } else {
        state.steering.steer(trimmed);
    }
    if let Ok(mut live) = state.live_run.lock()
        && live.active
    {
        live.current_phase = "已收到中途纠偏指令，即将转向".to_string();
    }
    Json(json!({
        "ok": true,
        "mode": if is_follow_up { "follow_up" } else { "steer" }
    }))
}

pub async fn post_turn_abort(
    State(state): State<ServerState>,
    body: Option<Json<AbortRequest>>,
) -> Json<Value> {
    let reason = body
        .and_then(|Json(b)| b.reason)
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "用户主动停止当前核验任务".to_string());
    state.steering.abort(reason.clone());
    if let Ok(mut live) = state.live_run.lock()
        && live.active
    {
        live.current_phase = "正在安全中止当前任务…".to_string();
    }
    Json(json!({ "ok": true, "reason": reason }))
}

pub fn emit_state_snapshot(state: &ServerState, sink: &dyn EventSink) {
    sink.emit(AgUiEvent::StateSnapshot {
        snapshot: json!({
            "invoices": snapshot_invoices(&state.ledger),
            "memories": snapshot_memories(&state.ledger),
            "config": state.current_cfg(),
            "artifacts": list_print_artifacts(),
        }),
    });
}

fn sse_response(rx: mpsc::UnboundedReceiver<AgUiEvent>) -> Response {
    let stream = UnboundedReceiverStream::new(rx).map(|ev| {
        let json = serde_json::to_string(&ev).unwrap_or_else(|_| "{}".to_string());
        Ok::<_, std::io::Error>(format!("data: {json}\n\n"))
    });
    let mut resp = Response::new(Body::from_stream(stream));
    resp.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("text/event-stream; charset=utf-8"),
    );
    resp.headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-cache"));
    resp.headers_mut()
        .insert(header::CONNECTION, HeaderValue::from_static("keep-alive"));
    resp
}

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
    active: &ActiveSessionState,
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
            emit_state_snapshot(state, sink);
            if !matches!(active.session.status, RunStatus::Suspended { .. }) {
                let msg_id = format!("msg_cfg_{}", Utc::now().timestamp_millis());
                sink.emit(AgUiEvent::TextMessageStart {
                    message_id: msg_id.clone(),
                    role: "assistant".to_string(),
                });
                sink.emit(AgUiEvent::TextMessageContent {
                    message_id: msg_id.clone(),
                    delta: "已保存您的报销身份、开票抬头与归类偏好。现在可以直接点击右上角「同步并核验票据」，或告诉我您要整理的报销周期。".to_string(),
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

pub async fn post_turn(State(state): State<ServerState>, Json(req): Json<TurnRequest>) -> Response {
    let (tx, rx) = mpsc::unbounded_channel();
    tokio::spawn(async move {
        let mut active = state.active.lock().await;
        state.steering.reset_abort();
        let mut timeline = active.timeline.clone();
        timeline.push(json!({
            "kind": "user",
            "id": format!("u_{}", Utc::now().timestamp_millis()),
            "text": req.prompt
        }));
        let started_at = begin_live_run(
            &state.live_run,
            &active.session.thread_id,
            &state.current_model(),
            &req.prompt,
        );
        let sink = LiveRecordingSink {
            inner: RecordingSink::new(tx, timeline),
            live_run: std::sync::Arc::clone(&state.live_run),
        };
        let runtime = state.runtime.read().ok().and_then(|g| g.clone());
        let mut run_status = "completed";

        if let Some(runtime) = runtime {
            let res = runtime
                .start_turn(&mut active.session, req.prompt, &sink)
                .await;
            emit_state_snapshot(&state, &sink);
            if let Err(err) = res {
                run_status = "error";
                sink.emit(AgUiEvent::RunError {
                    run_id: "run_error".to_string(),
                    message: err.to_string(),
                });
            }
        } else {
            run_status = "no_key";
            sink.emit(AgUiEvent::TextMessageContent {
                message_id: "msg_no_key".to_string(),
                delta: "智能核验引擎尚未配置凭证，请先在偏好设置中完成配置。".to_string(),
            });
            sink.emit(AgUiEvent::RunFinished {
                run_id: "run_no_key".to_string(),
            });
        }
        finish_live_run(&state.live_run, &state.ledger, run_status, started_at);
        active.timeline = sink.inner.into_timeline();
        persist_session(
            &state.ledger,
            &active.title,
            active.created_at,
            &active.session,
            &active.timeline,
        );
    });
    sse_response(rx)
}

pub async fn post_card_action(
    State(state): State<ServerState>,
    Json(action): Json<CardAction>,
) -> Response {
    let (tx, rx) = mpsc::unbounded_channel();
    tokio::spawn(async move {
        let mut active = state.active.lock().await;
        state.steering.reset_abort();
        let mut timeline = active.timeline.clone();
        let label = if action.action == "save_profile_config" {
            "已保存报销档案与偏好"
        } else {
            "已确认处理"
        };
        mark_card_resolved(&mut timeline, &action.card_id, label);
        let started_at = begin_live_run(
            &state.live_run,
            &active.session.thread_id,
            &state.current_model(),
            label,
        );
        let sink = LiveRecordingSink {
            inner: RecordingSink::new(tx, timeline),
            live_run: std::sync::Arc::clone(&state.live_run),
        };
        let mut run_status = "completed";

        let handled = action.action == "save_profile_config"
            && handle_profile_card_save(&state, &active, &action, &sink);
        if !handled && let Some(runtime) = state.runtime.read().ok().and_then(|g| g.clone()) {
            let res = runtime
                .resume_with_card_action(&mut active.session, action, &sink)
                .await;
            emit_state_snapshot(&state, &sink);
            if let Err(err) = res {
                run_status = "error";
                sink.emit(AgUiEvent::RunError {
                    run_id: "run_error".to_string(),
                    message: err.to_string(),
                });
            }
        }
        finish_live_run(&state.live_run, &state.ledger, run_status, started_at);
        active.timeline = sink.inner.into_timeline();
        persist_session(
            &state.ledger,
            &active.title,
            active.created_at,
            &active.session,
            &active.timeline,
        );
    });
    sse_response(rx)
}
