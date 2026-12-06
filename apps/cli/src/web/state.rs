use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, RwLock};

use chrono::{DateTime, Utc};
use invoice_agent::runtime::{AgentRuntime, AgentSession};
use invoice_agent::skills::{PromptCapabilities, SkillSummary};
use invoice_agent::steering::SteeringHandle;
use invoice_core::db::Ledger;
use invoice_core::model::{AppConfig, CompanyConfig, UserProfile};
use invoice_ingest::ocr::RapidOcrEngine;
use serde_json::Value;

use crate::feishu_cli::{env_or_dotenv, load_dotenv_map};
use crate::settings_store::{DesktopStatus, SettingsPayload, build_settings_payload};
use crate::web::habit_agent::HabitDistillerState;
use crate::web::hub::RunHub;
use crate::web::session::snapshot_memories;
use crate::web::settings_api::PendingDeviceAuth;
use crate::web::stream::build_runtime_and_status;
use crate::web::usage::LiveRunSnapshot;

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
    pub ocr_engine: Arc<RapidOcrEngine>,
    pub habit_distiller: Arc<HabitDistillerState>,
    pub pending_feishu_auth: Arc<tokio::sync::Mutex<Option<PendingDeviceAuth>>>,
    pub pending_feishu_reg: Arc<tokio::sync::Mutex<Option<PendingDeviceAuth>>>,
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
        workflow: invoice_core::model::WorkflowPreferences::default(),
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
                has_mail_source: false,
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
        let cfg = self.current_cfg();
        let status = self.current_status();
        let caps = PromptCapabilities {
            has_feishu_mail: status.has_mail_source,
            has_feishu_approval: status.has_feishu_approval,
            enable_substitute_invoices: cfg.workflow.enable_substitute_invoices,
            need_paper_sheet: cfg.workflow.need_paper_sheet,
        };
        crate::agents::build_reimbursement_agent_prompt(&memories, &self.skill_catalog, caps)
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
            Arc::clone(&self.ocr_engine),
        );
        if let Ok(mut guard) = self.runtime.write() {
            *guard = rt;
        }
        if let Ok(mut guard) = self.status.write() {
            *guard = st;
        }
    }
}
