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
use invoice_agent::vision::{infer_vision_support, parse_vision_override};
use invoice_core::db::Ledger;
use invoice_core::model::AppConfig;
use serde::Deserialize;
use serde_json::{Value, json};
use tokio::sync::mpsc;
use tokio_stream::StreamExt;
use tokio_stream::wrappers::UnboundedReceiverStream;

use crate::feishu_cli::{build_feishu_connectors, env_or_dotenv};
use crate::settings_store::DesktopStatus;
use crate::web_batch::{snapshot_batch_invoices, snapshot_reimbursed_ledger, snapshot_sessions};
use crate::web_kickoff::build_kickoff_action_prompt;
use crate::web_server::{ActiveSessionState, ServerState};
use crate::web_session::{
    RecordingSink, list_print_artifacts, persist_session, save_profile_from_payload,
    snapshot_memories,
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

    let model = env_or_dotenv(dotenv, "OPENAI_MODEL").unwrap_or_else(|| "gpt-4o-mini".to_string());
    let vision_support =
        parse_vision_override(env_or_dotenv(dotenv, "OPENAI_SUPPORTS_VISION").as_deref())
            .unwrap_or_else(|| infer_vision_support(&model));

    let runtime = env_or_dotenv(dotenv, "OPENAI_API_KEY").map(|api_key| {
        let api_base = env_or_dotenv(dotenv, "OPENAI_API_BASE")
            .unwrap_or_else(|| "https://api.openai.com/v1".to_string());
        let llm = Arc::new(
            OpenAiCompatibleLlm::new(OpenAiConfig {
                api_base,
                api_key,
                model: model.clone(),
            })
            .with_vision_support(vision_support),
        );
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
        llm_model: model,
        vision_support: vision_support.as_str().to_string(),
    };
    (runtime, status)
}

#[derive(Debug, Clone, serde::Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UploadedAttachment {
    pub path: String,
    pub filename: String,
    #[serde(default)]
    pub is_image: bool,
    #[serde(default)]
    pub url: String,
}

#[derive(Debug, Deserialize)]
pub struct TurnRequest {
    pub prompt: String,
    #[serde(default)]
    pub attachments: Vec<UploadedAttachment>,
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

pub fn emit_state_snapshot(state: &ServerState, batch_id: &str, sink: &dyn EventSink) {
    sink.emit(AgUiEvent::StateSnapshot {
        snapshot: json!({
            "invoices": snapshot_batch_invoices(&state.ledger, batch_id),
            "reimbursedLedger": snapshot_reimbursed_ledger(&state.ledger),
            "sessions": snapshot_sessions(&state.ledger),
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
            emit_state_snapshot(state, &active.session.thread_id, sink);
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

fn build_prompt_with_attachments(
    prompt: &str,
    attachments: &[UploadedAttachment],
) -> (String, Vec<String>) {
    if attachments.is_empty() {
        return (prompt.to_string(), Vec::new());
    }
    let mut lines = Vec::new();
    let mut image_paths = Vec::new();
    for att in attachments {
        let safe = att.path.starts_with("data/uploads/") && !att.path.contains("..");
        if !safe {
            continue;
        }
        let kind = if att.is_image {
            image_paths.push(att.path.clone());
            "图片，已直接附带图像内容"
        } else {
            "本地文件，可用 inspect_file 读取"
        };
        lines.push(format!(
            "- {}（{}，路径：{}）",
            att.filename, kind, att.path
        ));
    }
    if lines.is_empty() {
        return (prompt.to_string(), image_paths);
    }
    let combined = format!(
        "{prompt}\n\n[附带文件]\n{}\n（请严格按用户上述要求处理；如需读取本地 PDF/OFD 文件内容再调用 `inspect_file`，不要在用户未要求入账时擅自入账。）",
        lines.join("\n")
    );
    (combined, image_paths)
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
            "text": req.prompt,
            "attachments": req.attachments,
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
            let (agent_prompt, image_paths) =
                build_prompt_with_attachments(&req.prompt, &req.attachments);
            let res = runtime
                .start_turn_with_images(&mut active.session, agent_prompt, image_paths, &sink)
                .await;
            emit_state_snapshot(&state, &active.session.thread_id, &sink);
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

async fn handle_kickoff_card_action(
    state: &ServerState,
    active: &mut ActiveSessionState,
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
                delta: "好的，本批次仅处理本地上传文件。你可以直接把 PDF、OFD 或发票/收据照片拖进对话区，或点击输入框左侧回形针 / 粘贴截图上传。".to_string(),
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

    let res = runtime
        .start_turn(&mut active.session, kickoff_prompt, sink)
        .await;
    emit_state_snapshot(state, &active.session.thread_id, sink);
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
    let (tx, rx) = mpsc::unbounded_channel();
    tokio::spawn(async move {
        let mut active = state.active.lock().await;
        state.steering.reset_abort();
        let mut timeline = active.timeline.clone();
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
        mark_card_resolved(&mut timeline, &action.card_id, &label);
        let started_at = begin_live_run(
            &state.live_run,
            &active.session.thread_id,
            &state.current_model(),
            &label,
        );
        let sink = LiveRecordingSink {
            inner: RecordingSink::new(tx, timeline),
            live_run: std::sync::Arc::clone(&state.live_run),
        };
        let mut run_status = "completed";

        let mut handled = action.action == "save_profile_config"
            && handle_profile_card_save(&state, &active, &action, &sink);

        if !handled
            && !matches!(active.session.status, RunStatus::Suspended { .. })
            && let Some((_, maybe_prompt)) = kickoff_action
        {
            handled = true;
            run_status = handle_kickoff_card_action(
                &state,
                &mut active,
                &action.action,
                maybe_prompt,
                &sink,
            )
            .await;
        }

        if !handled && let Some(runtime) = state.runtime.read().ok().and_then(|g| g.clone()) {
            let res = runtime
                .resume_with_card_action(&mut active.session, action, &sink)
                .await;
            emit_state_snapshot(&state, &active.session.thread_id, &sink);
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
