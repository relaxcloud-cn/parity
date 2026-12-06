use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, RwLock};

use axum::body::Body;
use axum::extract::{DefaultBodyLimit, Path as AxumPath, State};
use axum::http::{HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, post};
use axum::{Json, Router};
use chrono::{DateTime, Utc};
use invoice_agent::runtime::{AgentRuntime, AgentSession};
use invoice_agent::skills::{
    PromptCapabilities, SkillSummary, build_progressive_system_prompt_with_caps,
    discover_skill_catalog,
};
use invoice_agent::steering::SteeringHandle;
use invoice_core::db::Ledger;
use invoice_core::model::{AppConfig, CompanyConfig, MemoryEntry, UserProfile};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::feishu_cli::{env_or_dotenv, load_dotenv_map};
use crate::settings_store::{DesktopStatus, SettingsPayload, build_settings_payload};
use crate::web::batch::{
    ReimbursedRecordDto, SessionSummaryDto, post_delete_session, post_fx_convert,
    post_rename_session, snapshot_batch_invoices, snapshot_reimbursed_ledger, snapshot_sessions,
};
use crate::web::habit_agent::HabitDistillerState;
use crate::web::habit_chat::post_habit_chat;
use crate::web::hub::{RunHub, get_session_stream};
use crate::web::invoices::{
    delete_memory_entry, post_invoice_status, post_invoice_update, post_memory_upsert,
};
use crate::web::kickoff::build_batch_kickoff;
use crate::web::llm_discover::{get_llm_discover, post_llm_models};
use crate::web::print::post_invoice_print_pages;
use crate::web::rules::{
    get_memory_suggestions, post_discover_habits, post_dismiss_habit_suggestion,
};
use crate::web::session::{
    ArtifactFileDto, InvoiceRowDto, default_batch_title, list_print_artifacts, persist_session,
    resolve_artifact_path, seed_onboarding_timeline, snapshot_memories,
};
use crate::web::settings_api::{
    PendingDeviceAuth, disconnect_feishu, get_settings, poll_feishu_auth, put_settings,
    start_feishu_auth,
};
use crate::web::stream::{
    build_runtime_and_status, post_card_action, post_turn, post_turn_abort, post_turn_steer,
};
use crate::web::uploads::post_upload_invoice;
use crate::web::usage::{LiveRunSnapshot, get_usage_overview};

#[derive(Debug, Clone)]
pub struct WebServerConfig {
    pub addr: String,
    pub db_path: PathBuf,
    pub env_file: PathBuf,
    pub config_path: PathBuf,
    pub feishu_token_path: PathBuf,
    pub skills_dir: PathBuf,
    pub output_dir: PathBuf,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ActiveSessionPayload {
    thread_id: String,
    title: String,
    timeline: Vec<Value>,
    usage: invoice_agent::llm::TokenUsage,
    is_running: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct WorkbenchInitPayload {
    invoices: Vec<InvoiceRowDto>,
    reimbursed_ledger: Vec<ReimbursedRecordDto>,
    status: DesktopStatus,
    config: AppConfig,
    memories: Vec<MemoryEntry>,
    artifacts: Vec<ArtifactFileDto>,
    active_session: ActiveSessionPayload,
    sessions: Vec<SessionSummaryDto>,
}

#[derive(Debug, Deserialize)]
struct NewSessionRequest {
    title: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SelectSessionRequest {
    thread_id: String,
}

pub struct ActiveSessionState {
    pub title: String,
    pub created_at: DateTime<Utc>,
    pub session: AgentSession,
    pub timeline: Vec<Value>,
}

#[derive(Clone)]
pub struct ServerState {
    pub ledger: Arc<Mutex<Ledger>>,
    pub env_file: PathBuf,
    pub config_path: PathBuf,
    pub feishu_token_path: PathBuf,
    pub output_dir: PathBuf,
    pub db_path_str: String,
    pub cfg: Arc<RwLock<AppConfig>>,
    pub dotenv: Arc<RwLock<HashMap<String, String>>>,
    pub runtime: Arc<RwLock<Option<Arc<AgentRuntime>>>>,
    pub status: Arc<RwLock<DesktopStatus>>,
    pub skill_catalog: Arc<Vec<SkillSummary>>,
    pub active: Arc<tokio::sync::Mutex<ActiveSessionState>>,
    pub live_run: Arc<Mutex<LiveRunSnapshot>>,
    pub run_hub: RunHub,
    pub steering: SteeringHandle,
    pub habit_distiller: Arc<HabitDistillerState>,
    pub pending_feishu_auth: Arc<tokio::sync::Mutex<Option<PendingDeviceAuth>>>,
}

fn empty_app_config() -> AppConfig {
    AppConfig {
        profile: UserProfile {
            name: String::new(),
            department: String::new(),
            title: String::new(),
        },
        company: CompanyConfig {
            buyer_name: String::new(),
            buyer_tax_id: String::new(),
        },
        allowed_download_domains: Vec::new(),
    }
}

impl ServerState {
    pub fn current_cfg(&self) -> AppConfig {
        self.cfg
            .read()
            .map_or_else(|_| empty_app_config(), |g| g.clone())
    }

    pub fn current_model(&self) -> String {
        let dotenv = self
            .dotenv
            .read()
            .map_or_else(|_| HashMap::new(), |g| g.clone());
        env_or_dotenv(&dotenv, "OPENAI_MODEL").unwrap_or_else(|| "gpt-4o-mini".to_string())
    }

    pub fn current_status(&self) -> DesktopStatus {
        self.status.read().map_or_else(
            |_| DesktopStatus {
                has_llm: false,
                has_feishu_mail: false,
                has_feishu_approval: false,
                db_path: self.db_path_str.clone(),
                llm_model: String::new(),
                vision_support: "auto".to_string(),
            },
            |g| g.clone(),
        )
    }

    pub fn snapshot_settings(&self) -> SettingsPayload {
        let dotenv = self
            .dotenv
            .read()
            .map_or_else(|_| HashMap::new(), |g| g.clone());
        build_settings_payload(
            &dotenv,
            &self.current_cfg(),
            self.current_status(),
            &self.feishu_token_path,
        )
    }

    pub fn build_current_system_prompt(&self) -> String {
        let memories = snapshot_memories(&self.ledger);
        let status = self.current_status();
        let caps = PromptCapabilities {
            has_feishu_mail: status.has_feishu_mail,
            has_feishu_approval: status.has_feishu_approval,
        };
        build_progressive_system_prompt_with_caps(&memories, &self.skill_catalog, caps)
    }

    pub fn reload(&self) {
        let fresh_dotenv = load_dotenv_map(&self.env_file);
        if let Ok(mut guard) = self.dotenv.write() {
            (*guard).clone_from(&fresh_dotenv);
        }
        let cfg = self.current_cfg();
        let (rt, st) = build_runtime_and_status(
            &fresh_dotenv,
            &cfg,
            &self.ledger,
            &self.config_path,
            &self.feishu_token_path,
            &self.output_dir,
            &self.db_path_str,
            self.steering.clone(),
        );
        if let Ok(mut guard) = self.runtime.write() {
            *guard = rt;
        }
        if let Ok(mut guard) = self.status.write() {
            *guard = st;
        }
    }
}

async fn get_workbench(State(state): State<ServerState>) -> Json<WorkbenchInitPayload> {
    let active = state.active.lock().await;
    let thread_id = active.session.thread_id.clone();
    Json(WorkbenchInitPayload {
        invoices: snapshot_batch_invoices(&state.ledger, &thread_id),
        reimbursed_ledger: snapshot_reimbursed_ledger(&state.ledger),
        status: state.current_status(),
        config: state.current_cfg(),
        memories: snapshot_memories(&state.ledger),
        artifacts: list_print_artifacts(),
        active_session: ActiveSessionPayload {
            is_running: state.run_hub.is_running(&thread_id),
            thread_id,
            title: active.title.clone(),
            timeline: active.timeline.clone(),
            usage: active.session.usage,
        },
        sessions: snapshot_sessions(&state.ledger),
    })
}

async fn post_new_session(
    State(state): State<ServerState>,
    Json(req): Json<NewSessionRequest>,
) -> Json<ActiveSessionPayload> {
    let memories = snapshot_memories(&state.ledger);
    let title = req
        .title
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(default_batch_title);
    let now = Utc::now();
    let cfg = state.current_cfg();
    let status = state.current_status();
    let caps = PromptCapabilities {
        has_feishu_mail: status.has_feishu_mail,
        has_feishu_approval: status.has_feishu_approval,
    };
    let mut session = AgentSession::new(
        build_progressive_system_prompt_with_caps(&memories, &state.skill_catalog, caps),
        12,
    );
    let (opening, kickoff_card) =
        build_batch_kickoff(&title, &state.ledger, &cfg, &status, &memories);
    session
        .messages
        .push(invoice_agent::llm::Message::assistant(
            opening.clone(),
            Vec::new(),
        ));
    let timeline = vec![
        serde_json::json!({
            "kind": "assistant",
            "id": format!("msg_kickoff_{}", now.timestamp_millis()),
            "text": opening,
            "streaming": false,
        }),
        serde_json::json!({
            "kind": "card",
            "id": kickoff_card.card_id,
            "card": kickoff_card,
            "state": "pending",
        }),
    ];
    let thread_id = session.thread_id.clone();
    persist_session(&state.ledger, &title, now, &session, &timeline);

    let mut active = state.active.lock().await;
    active.title.clone_from(&title);
    active.created_at = now;
    active.session = session;
    active.timeline.clone_from(&timeline);

    Json(ActiveSessionPayload {
        thread_id,
        title,
        timeline,
        usage: invoice_agent::llm::TokenUsage::default(),
        is_running: false,
    })
}

async fn post_select_session(
    State(state): State<ServerState>,
    Json(req): Json<SelectSessionRequest>,
) -> Result<Json<ActiveSessionPayload>, StatusCode> {
    let rec = state
        .ledger
        .lock()
        .ok()
        .and_then(|g| g.get_workbench_session(&req.thread_id).ok().flatten())
        .ok_or(StatusCode::NOT_FOUND)?;
    let session: AgentSession =
        serde_json::from_str(&rec.agent_session_json).map_err(|_| StatusCode::BAD_REQUEST)?;
    let timeline: Vec<Value> = serde_json::from_str(&rec.timeline_json).unwrap_or_default();

    let mut active = state.active.lock().await;
    active.title.clone_from(&rec.title);
    active.created_at = rec.created_at;
    active.session = session;
    active.timeline.clone_from(&timeline);

    let usage = active.session.usage;
    let is_running = state.run_hub.is_running(&rec.thread_id);
    Ok(Json(ActiveSessionPayload {
        thread_id: rec.thread_id,
        title: rec.title,
        timeline,
        usage,
        is_running,
    }))
}

async fn get_artifact(AxumPath(rel_path): AxumPath<String>) -> Response {
    let Some((path, mime)) = resolve_artifact_path(&rel_path) else {
        return (StatusCode::NOT_FOUND, "not found").into_response();
    };
    let Ok(bytes) = tokio::fs::read(&path).await else {
        return (StatusCode::NOT_FOUND, "not found").into_response();
    };
    let mut resp = Response::new(Body::from(bytes));
    resp.headers_mut()
        .insert(header::CONTENT_TYPE, HeaderValue::from_static(mime));
    resp
}

async fn health() -> impl IntoResponse {
    (StatusCode::OK, "ok")
}

fn load_or_init_active_session(
    ledger: &Arc<Mutex<Ledger>>,
    cfg: &AppConfig,
    memories: &[MemoryEntry],
    skill_catalog: &[SkillSummary],
    caps: PromptCapabilities,
) -> ActiveSessionState {
    if let Some(rec) = ledger
        .lock()
        .ok()
        .and_then(|g| g.get_latest_workbench_session().ok().flatten())
        && let Ok(session) = serde_json::from_str::<AgentSession>(&rec.agent_session_json)
    {
        if let Ok(g) = ledger.lock() {
            let _ = g.assign_orphan_invoices_to_batch(&session.thread_id);
        }
        let timeline = serde_json::from_str(&rec.timeline_json).unwrap_or_default();
        return ActiveSessionState {
            title: rec.title,
            created_at: rec.created_at,
            session,
            timeline,
        };
    }

    let now = Utc::now();
    let title = default_batch_title();
    let session = AgentSession::new(
        build_progressive_system_prompt_with_caps(memories, skill_catalog, caps),
        12,
    );
    let timeline = seed_onboarding_timeline(cfg, memories);
    persist_session(ledger, &title, now, &session, &timeline);
    if let Ok(g) = ledger.lock() {
        let _ = g.assign_orphan_invoices_to_batch(&session.thread_id);
    }
    ActiveSessionState {
        title,
        created_at: now,
        session,
        timeline,
    }
}

pub async fn run_web_server(
    wcfg: WebServerConfig,
    dotenv: &HashMap<String, String>,
    cfg: &AppConfig,
) -> anyhow::Result<()> {
    if let Some(parent) = wcfg.db_path.parent()
        && !parent.as_os_str().is_empty()
    {
        std::fs::create_dir_all(parent)?;
    }
    let ledger = Arc::new(Mutex::new(Ledger::open(&wcfg.db_path)?));
    let memories = snapshot_memories(&ledger);
    let skill_catalog = discover_skill_catalog(&wcfg.skills_dir);
    let db_path_str = wcfg.db_path.display().to_string();

    let steering = SteeringHandle::new();
    let (runtime, status) = build_runtime_and_status(
        dotenv,
        cfg,
        &ledger,
        &wcfg.config_path,
        &wcfg.feishu_token_path,
        &wcfg.output_dir,
        &db_path_str,
        steering.clone(),
    );
    let caps = PromptCapabilities {
        has_feishu_mail: status.has_feishu_mail,
        has_feishu_approval: status.has_feishu_approval,
    };
    let active = load_or_init_active_session(&ledger, cfg, &memories, &skill_catalog, caps);

    let state = ServerState {
        ledger,
        env_file: wcfg.env_file,
        config_path: wcfg.config_path,
        feishu_token_path: wcfg.feishu_token_path,
        output_dir: wcfg.output_dir,
        db_path_str,
        cfg: Arc::new(RwLock::new(cfg.clone())),
        dotenv: Arc::new(RwLock::new(dotenv.clone())),
        runtime: Arc::new(RwLock::new(runtime)),
        status: Arc::new(RwLock::new(status)),
        skill_catalog: Arc::new(skill_catalog),
        active: Arc::new(tokio::sync::Mutex::new(active)),
        live_run: Arc::new(Mutex::new(LiveRunSnapshot::default())),
        run_hub: RunHub::new(),
        steering,
        habit_distiller: Arc::new(HabitDistillerState::new()),
        pending_feishu_auth: Arc::new(tokio::sync::Mutex::new(None)),
    };

    let app = build_router(state);

    let listener = tokio::net::TcpListener::bind(&wcfg.addr).await?;
    println!("Invoice Agent HTTP API listening on http://{}", wcfg.addr);
    axum::serve(listener, app).await?;
    Ok(())
}

fn build_router(state: ServerState) -> Router {
    Router::new()
        .route("/api/health", get(health))
        .route("/api/workbench", get(get_workbench))
        .route("/api/usage", get(get_usage_overview))
        .route("/api/sessions", post(post_new_session))
        .route("/api/sessions/select", post(post_select_session))
        .route("/api/sessions/rename", post(post_rename_session))
        .route("/api/sessions/delete", post(post_delete_session))
        .route("/api/sessions/{thread_id}/stream", get(get_session_stream))
        .route("/api/turn", post(post_turn))
        .route("/api/turn/steer", post(post_turn_steer))
        .route("/api/turn/abort", post(post_turn_abort))
        .route("/api/card-action", post(post_card_action))
        .route("/api/invoices/status", post(post_invoice_status))
        .route("/api/invoices/update", post(post_invoice_update))
        .route("/api/fx/convert", post(post_fx_convert))
        .route("/api/invoices/print-pages", post(post_invoice_print_pages))
        .route("/api/memories", post(post_memory_upsert))
        .route("/api/memories/chat", post(post_habit_chat))
        .route("/api/memories/suggestions", get(get_memory_suggestions))
        .route("/api/memories/discover", post(post_discover_habits))
        .route(
            "/api/memories/suggestions/{key}/dismiss",
            post(post_dismiss_habit_suggestion),
        )
        .route("/api/memories/{key}", delete(delete_memory_entry))
        .route(
            "/api/uploads",
            post(post_upload_invoice).layer(DefaultBodyLimit::max(20 * 1024 * 1024)),
        )
        .route("/api/artifacts/{*path}", get(get_artifact))
        .route("/api/settings", get(get_settings).put(put_settings))
        .route("/api/llm/discover", get(get_llm_discover))
        .route("/api/llm/models", post(post_llm_models))
        .route("/api/feishu/auth/start", post(start_feishu_auth))
        .route("/api/feishu/auth/poll", get(poll_feishu_auth))
        .route("/api/feishu/auth/disconnect", post(disconnect_feishu))
        .with_state(state)
}
