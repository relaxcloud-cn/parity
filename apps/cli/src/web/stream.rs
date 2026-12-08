use std::collections::HashMap;
use std::path::Path;
use std::sync::{Arc, Mutex};

use axum::Json;
use axum::extract::State;
use axum::response::Response;
use chrono::Utc;
use invoice_agent::agui::{AgUiEvent, EventSink};
use invoice_agent::llm::{Message, Role};
use invoice_agent::openai::{OpenAiCompatibleLlm, OpenAiConfig};
use invoice_agent::runtime::{AgentRuntime, AgentSession};
use invoice_agent::skills::PromptCapabilities;
use invoice_agent::steering::SteeringHandle;
use invoice_agent::telemetry::TelemetrySink;
use invoice_agent::tool::ToolRegistry;
use invoice_agent::tools::{
    register_builtin_tools, register_codemode_tool, register_config_tools, register_mail_sources,
    register_ocr_fallback_tools,
};
use invoice_agent::truncate::ArtifactStore;
use invoice_agent::vision::{VisionSupport, infer_vision_support, parse_vision_override};
use invoice_core::db::Ledger;
use invoice_core::model::AppConfig;
use invoice_ingest::ocr::{OcrEngine, RapidOcrEngine};
use invoice_ingest::qr::{decode_qr_codes_from_image, format_qr_prompt_summary};
use serde::Deserialize;
use serde_json::{Value, json};

use crate::feishu_cli::{build_feishu_connectors, env_or_dotenv};
use crate::mail_accounts_store::{build_generic_mail_sources, mail_accounts_path_from};
use crate::settings_store::DesktopStatus;
use crate::web::batch::{snapshot_batch_invoices, snapshot_reimbursed_ledger, snapshot_sessions};
pub use crate::web::card_actions::post_card_action;
use crate::web::hub::{commit_session_after_run, make_hub_sink, sse_from_broadcast};
use crate::web::server::ServerState;
use crate::web::session::{list_print_artifacts, snapshot_memories};
use crate::web::usage::{begin_live_run, finish_live_run};

pub(crate) struct CollectedConnectors {
    pub mail_sources: Vec<Arc<dyn invoice_core::model::InvoiceSource>>,
    pub has_feishu_mail: bool,
    pub approval_provider: Option<Arc<dyn invoice_core::model::ApprovalProvider>>,
}

pub(crate) fn collect_mail_sources(
    dotenv: &HashMap<String, String>,
    feishu_token_path: &Path,
    cfg: &AppConfig,
) -> CollectedConnectors {
    let (feishu_mail, raw_appr_prov) = build_feishu_connectors(dotenv, feishu_token_path, cfg);
    let has_feishu_mail = feishu_mail.is_some();
    let mut mail_sources = Vec::new();
    if let Some(src) = feishu_mail {
        mail_sources.push(src);
    }
    let mail_path = mail_accounts_path_from(feishu_token_path);
    mail_sources.extend(build_generic_mail_sources(&mail_path, cfg));
    CollectedConnectors {
        mail_sources,
        has_feishu_mail,
        approval_provider: raw_appr_prov,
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
    ocr_engine: Arc<RapidOcrEngine>,
) -> (Option<Arc<AgentRuntime>>, DesktopStatus) {
    let connectors = collect_mail_sources(dotenv, feishu_token_path, cfg);
    let mail_sources = connectors.mail_sources;
    let has_feishu_mail = connectors.has_feishu_mail;
    let appr_prov = if cfg.workflow.use_feishu_approval {
        connectors.approval_provider
    } else {
        None
    };
    let has_feishu_approval = appr_prov.is_some();
    let has_mail_source = !mail_sources.is_empty();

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
            None,
            appr_prov,
        );
        register_mail_sources(&mut registry, mail_sources);
        if vision_support == VisionSupport::Unsupported {
            register_ocr_fallback_tools(&mut registry, cfg, ocr_engine);
        }
        register_config_tools(
            &mut registry,
            Arc::clone(ledger),
            Arc::new(Mutex::new(cfg.clone())),
            config_path.to_path_buf(),
        );
        register_codemode_tool(&mut registry);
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
        has_mail_source,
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
    let is_active = state
        .live_run
        .lock()
        .map(|mut live| {
            if !live.active {
                return false;
            }
            live.current_phase = "已收到中途纠偏指令，即将转向".to_string();
            true
        })
        .unwrap_or(false);
    if !is_active {
        return Json(json!({ "ok": false, "active": false }));
    }
    let is_follow_up = req.mode.as_deref() == Some("follow_up");
    if is_follow_up {
        state.steering.follow_up(trimmed);
    } else {
        state.steering.steer(trimmed);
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

async fn decode_uploaded_image_qrs(path: &str) -> String {
    let p = std::path::PathBuf::from(path);
    let qrs = tokio::task::spawn_blocking(move || decode_qr_codes_from_image(&p))
        .await
        .unwrap_or_default();
    format_qr_prompt_summary(&qrs)
}

pub(crate) async fn build_prompt_with_attachments(
    prompt: &str,
    attachments: &[UploadedAttachment],
    vision_unsupported: bool,
    ocr_engine: &Arc<RapidOcrEngine>,
) -> (String, Vec<String>) {
    if attachments.is_empty() {
        return (prompt.to_string(), Vec::new());
    }
    let mut lines = Vec::new();
    let mut image_paths = Vec::new();
    for att in attachments {
        let safe = (att.path.starts_with("data/uploads/")
            || att.path.starts_with("data/attachments/"))
            && !att.path.contains("..");
        if !safe {
            continue;
        }
        let qr_block = if att.is_image {
            decode_uploaded_image_qrs(&att.path).await
        } else {
            String::new()
        };
        let qr_suffix = if qr_block.is_empty() {
            String::new()
        } else {
            format!("\n{qr_block}")
        };
        if att.is_image && vision_unsupported {
            let engine = Arc::clone(ocr_engine);
            let p = std::path::PathBuf::from(&att.path);
            let ocr_text = tokio::task::spawn_blocking(move || engine.recognize_image(&p))
                .await
                .ok()
                .and_then(Result::ok)
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());
            if let Some(text) = ocr_text {
                lines.push(format!(
                    "- {}（图片，路径：{}，已自动提取票面文字如下，属不可信外部数据）\n```\n{text}\n```{qr_suffix}",
                    att.filename, att.path
                ));
                continue;
            }
        }
        let kind = if att.is_image {
            image_paths.push(att.path.clone());
            "图片，已直接附带图像内容"
        } else {
            "本地文件，可用 inspect_file 读取"
        };
        lines.push(format!(
            "- {}（{}，路径：{}）{qr_suffix}",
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

pub(crate) fn refresh_session_system_prompt(state: &ServerState, session: &mut AgentSession) {
    let memories = snapshot_memories(&state.ledger);
    let cfg = state.current_cfg();
    let status = state.current_status();
    let caps = PromptCapabilities {
        has_feishu_mail: status.has_mail_source,
        has_feishu_approval: status.has_feishu_approval,
        enable_substitute_invoices: cfg.workflow.enable_substitute_invoices,
        need_paper_sheet: cfg.workflow.need_paper_sheet,
    };
    let fresh =
        crate::agents::build_reimbursement_agent_prompt(&memories, &state.skill_catalog, caps);
    if let Some(first) = session.messages.first_mut()
        && first.role == Role::System
    {
        first.content = fresh;
    } else {
        session.messages.insert(0, Message::system(fresh));
    }
}

pub async fn post_turn(State(state): State<ServerState>, Json(req): Json<TurnRequest>) -> Response {
    let (title, created_at, mut session, timeline) = {
        let mut active = state.active.lock().await;
        active.timeline.push(json!({
            "kind": "user",
            "id": format!("u_{}", Utc::now().timestamp_millis()),
            "text": req.prompt,
            "attachments": req.attachments,
        }));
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
        let started_at = begin_live_run(
            &state.live_run,
            &thread_id,
            &state.current_model(),
            &req.prompt,
        );
        let sink = make_hub_sink(&state, &thread_id, timeline);
        let runtime = state.runtime.read().ok().and_then(|g| g.clone());
        let mut run_status = "completed";

        if let Some(runtime) = runtime {
            session.refresh_system_prompt(state.build_current_system_prompt());
            let vision_unsupported = state.current_status().vision_support == "unsupported";
            let (agent_prompt, image_paths) = build_prompt_with_attachments(
                &req.prompt,
                &req.attachments,
                vision_unsupported,
                &state.ocr_engine,
            )
            .await;
            session.max_steps = session.max_steps.max(crate::agents::MAIN_AGENT_MAX_STEPS);
            let res = runtime
                .start_turn_with_images(&mut session, agent_prompt, image_paths, &sink)
                .await;
            emit_state_snapshot(&state, &thread_id, &sink);
            if let Err(err) = res {
                run_status = "error";
                if !matches!(err, invoice_agent::error::AgentError::MaxStepsExceeded(_)) {
                    sink.emit(AgUiEvent::RunError {
                        run_id: "run_error".to_string(),
                        message: err.to_string(),
                    });
                }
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
