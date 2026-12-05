use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, RwLock};

use axum::body::Body;
use axum::extract::{DefaultBodyLimit, Path as AxumPath, Query, State};
use axum::http::{HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use chrono::{DateTime, Utc};
use invoice_agent::runtime::{AgentRuntime, AgentSession};
use invoice_agent::skills::{build_system_prompt, load_all_skills};
use invoice_agent::steering::SteeringHandle;
use invoice_core::db::{Ledger, WorkbenchSessionSummary};
use invoice_core::model::{AppConfig, CompanyConfig, MemoryEntry, UserProfile};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::feishu_cli::{env_or_dotenv, load_dotenv_map};
use crate::settings_api::{
    PendingDeviceAuth, disconnect_feishu, get_settings, poll_feishu_auth, put_settings,
    start_feishu_auth,
};
use crate::settings_store::{DesktopStatus, SettingsPayload, build_settings_payload};
use crate::web_session::{
    ArtifactFileDto, InvoiceRowDto, default_batch_title, list_print_artifacts, persist_session,
    resolve_artifact_path, seed_onboarding_timeline, snapshot_invoices, snapshot_memories,
    update_invoices_reimbursement_status,
};
use crate::web_stream::{
    build_runtime_and_status, post_card_action, post_turn, post_turn_abort, post_turn_steer,
};
use crate::web_usage::{LiveRunSnapshot, get_usage_overview};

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
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct WorkbenchInitPayload {
    invoices: Vec<InvoiceRowDto>,
    status: DesktopStatus,
    config: AppConfig,
    memories: Vec<MemoryEntry>,
    artifacts: Vec<ArtifactFileDto>,
    active_session: ActiveSessionPayload,
    sessions: Vec<WorkbenchSessionSummary>,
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
    pub skills: Arc<Vec<String>>,
    pub active: Arc<tokio::sync::Mutex<ActiveSessionState>>,
    pub live_run: Arc<Mutex<LiveRunSnapshot>>,
    pub steering: SteeringHandle,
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
    let sessions = state
        .ledger
        .lock()
        .ok()
        .and_then(|g| g.list_workbench_sessions().ok())
        .unwrap_or_default();
    Json(WorkbenchInitPayload {
        invoices: snapshot_invoices(&state.ledger),
        status: state.current_status(),
        config: state.current_cfg(),
        memories: snapshot_memories(&state.ledger),
        artifacts: list_print_artifacts(),
        active_session: ActiveSessionPayload {
            thread_id: active.session.thread_id.clone(),
            title: active.title.clone(),
            timeline: active.timeline.clone(),
            usage: active.session.usage,
        },
        sessions,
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
    let session = AgentSession::new(build_system_prompt(&memories, &state.skills), 12);
    let thread_id = session.thread_id.clone();
    persist_session(&state.ledger, &title, now, &session, &[]);

    let mut active = state.active.lock().await;
    active.title.clone_from(&title);
    active.created_at = now;
    active.session = session;
    active.timeline = Vec::new();

    Json(ActiveSessionPayload {
        thread_id,
        title,
        timeline: Vec::new(),
        usage: invoice_agent::llm::TokenUsage::default(),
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
    Ok(Json(ActiveSessionPayload {
        thread_id: rec.thread_id,
        title: rec.title,
        timeline,
        usage,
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

#[derive(Debug, Deserialize)]
struct UpdateInvoiceStatusRequest {
    ids: Vec<String>,
    status: invoice_core::model::InvoiceStatus,
}

async fn post_invoice_status(
    State(state): State<ServerState>,
    Json(req): Json<UpdateInvoiceStatusRequest>,
) -> Result<Json<Value>, StatusCode> {
    let invoices = update_invoices_reimbursement_status(&state.ledger, &req.ids, req.status)
        .map_err(|_| StatusCode::BAD_REQUEST)?;
    Ok(Json(serde_json::json!({ "invoices": invoices })))
}

#[derive(Debug, Deserialize)]
struct UploadQuery {
    filename: String,
}

fn sanitize_upload_name(raw: &str) -> Option<String> {
    let base = std::path::Path::new(raw)
        .file_name()
        .and_then(|n| n.to_str())?
        .trim();
    let cleaned: String = base
        .chars()
        .map(|c| match c {
            '/' | '\\' | '\0' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '_',
            _ => c,
        })
        .collect();
    let ext = std::path::Path::new(&cleaned)
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)?;
    if !matches!(
        ext.as_str(),
        "pdf" | "ofd" | "png" | "jpg" | "jpeg" | "webp" | "xml"
    ) {
        return None;
    }
    Some(cleaned)
}

async fn post_upload_invoice(
    Query(q): Query<UploadQuery>,
    bytes: axum::body::Bytes,
) -> Result<Json<Value>, StatusCode> {
    if bytes.is_empty() || bytes.len() > 20 * 1024 * 1024 {
        return Err(StatusCode::BAD_REQUEST);
    }
    let safe_name = sanitize_upload_name(&q.filename).ok_or(StatusCode::BAD_REQUEST)?;
    let dir = PathBuf::from("data/uploads");
    tokio::fs::create_dir_all(&dir)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    let short_id = &uuid::Uuid::new_v4().simple().to_string()[..8];
    let target = dir.join(format!("{short_id}_{safe_name}"));
    tokio::fs::write(&target, &bytes)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    Ok(Json(serde_json::json!({
        "path": target.display().to_string(),
        "filename": safe_name,
        "sizeBytes": bytes.len(),
    })))
}

async fn health() -> impl IntoResponse {
    (StatusCode::OK, "ok")
}

fn load_or_init_active_session(
    ledger: &Arc<Mutex<Ledger>>,
    cfg: &AppConfig,
    memories: &[MemoryEntry],
    skills: &[String],
) -> ActiveSessionState {
    if let Some(rec) = ledger
        .lock()
        .ok()
        .and_then(|g| g.get_latest_workbench_session().ok().flatten())
        && let Ok(session) = serde_json::from_str::<AgentSession>(&rec.agent_session_json)
    {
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
    let session = AgentSession::new(build_system_prompt(memories, skills), 12);
    let timeline = seed_onboarding_timeline(cfg, memories);
    persist_session(ledger, &title, now, &session, &timeline);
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
    let skills = load_all_skills(&wcfg.skills_dir);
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
    let active = load_or_init_active_session(&ledger, cfg, &memories, &skills);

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
        skills: Arc::new(skills),
        active: Arc::new(tokio::sync::Mutex::new(active)),
        live_run: Arc::new(Mutex::new(LiveRunSnapshot::default())),
        steering,
        pending_feishu_auth: Arc::new(tokio::sync::Mutex::new(None)),
    };

    let app = Router::new()
        .route("/api/health", get(health))
        .route("/api/workbench", get(get_workbench))
        .route("/api/usage", get(get_usage_overview))
        .route("/api/sessions", post(post_new_session))
        .route("/api/sessions/select", post(post_select_session))
        .route("/api/turn", post(post_turn))
        .route("/api/turn/steer", post(post_turn_steer))
        .route("/api/turn/abort", post(post_turn_abort))
        .route("/api/card-action", post(post_card_action))
        .route("/api/invoices/status", post(post_invoice_status))
        .route(
            "/api/uploads",
            post(post_upload_invoice).layer(DefaultBodyLimit::max(20 * 1024 * 1024)),
        )
        .route("/api/artifacts/{*path}", get(get_artifact))
        .route("/api/settings", get(get_settings).put(put_settings))
        .route("/api/feishu/auth/start", post(start_feishu_auth))
        .route("/api/feishu/auth/poll", get(poll_feishu_auth))
        .route("/api/feishu/auth/disconnect", post(disconnect_feishu))
        .with_state(state);

    let listener = tokio::net::TcpListener::bind(&wcfg.addr).await?;
    println!("Invoice Agent HTTP API listening on http://{}", wcfg.addr);
    axum::serve(listener, app).await?;
    Ok(())
}
