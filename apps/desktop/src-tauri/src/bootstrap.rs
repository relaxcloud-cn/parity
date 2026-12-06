use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use invoice_agent::openai::{OpenAiCompatibleLlm, OpenAiConfig};
use invoice_agent::runtime::{AgentRuntime, AgentSession};
use invoice_agent::skills::{build_system_prompt, load_skill};
use invoice_agent::tool::ToolRegistry;
use invoice_agent::tools::register_builtin_tools;
use invoice_connector_feishu::approval::FeishuApprovalProvider;
use invoice_connector_feishu::auth::{FeishuAuth, FeishuCredentials, OAuthToken};
use invoice_connector_feishu::mail::FeishuMailSource;
use invoice_core::db::Ledger;
use invoice_core::model::{
    AppConfig, ApprovalProvider, CompanyConfig, InvoiceSource, UserProfile,
    default_allowed_download_domains,
};
use serde::Serialize;

const SKILL_NAMES: [&str; 4] = [
    "reconcile-and-pack",
    "railway-12306",
    "ride-hailing-pairing",
    "reimbursement-sheets",
];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopStatus {
    pub has_llm: bool,
    pub has_feishu_mail: bool,
    pub has_feishu_approval: bool,
    pub db_path: String,
}

pub struct DesktopBoot {
    pub ledger: Option<Arc<Mutex<Ledger>>>,
    pub runtime: Option<AgentRuntime>,
    pub session: Mutex<AgentSession>,
    pub status: DesktopStatus,
}

/// 向上查找仓库/运行根目录（Tauri dev 模式下 cwd 可能是 `apps/desktop/src-tauri`）
pub fn resolve_project_root() -> PathBuf {
    let cwd = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    let mut dir = Some(cwd.as_path());
    for _ in 0..5 {
        let Some(candidate) = dir else { break };
        if candidate.join(".env").is_file()
            || candidate.join("data/ledger.db").is_file()
            || candidate.join("skills").is_dir()
        {
            return candidate.to_path_buf();
        }
        dir = candidate.parent();
    }
    cwd
}

pub fn load_dotenv_map(path: &Path) -> HashMap<String, String> {
    let mut map = HashMap::new();
    let Ok(raw) = std::fs::read_to_string(path) else {
        return map;
    };
    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        if let Some((k, v)) = trimmed.split_once('=') {
            let key = k.trim();
            let val = v.trim().trim_matches('"').trim_matches('\'');
            if !key.is_empty() && !val.is_empty() {
                map.insert(key.to_string(), val.to_string());
            }
        }
    }
    map
}

pub fn env_or_dotenv(dotenv: &HashMap<String, String>, key: &str) -> Option<String> {
    std::env::var(key)
        .ok()
        .filter(|s| !s.trim().is_empty())
        .or_else(|| dotenv.get(key).cloned().filter(|s| !s.trim().is_empty()))
}

fn load_app_config(path: &Path) -> AppConfig {
    if let Ok(raw) = std::fs::read_to_string(path)
        && let Ok(mut cfg) = serde_yaml::from_str::<AppConfig>(&raw)
    {
        if cfg.allowed_download_domains.is_empty() {
            cfg.allowed_download_domains = default_allowed_download_domains();
        }
        return cfg;
    }
    AppConfig {
        profile: UserProfile {
            name: "张三".to_string(),
            department: "技术部".to_string(),
            title: "工程师".to_string(),
        },
        company: CompanyConfig {
            buyer_name: "示例科技有限公司".to_string(),
            buyer_tax_id: "91110000XXXXXXXXXX".to_string(),
        },
        allowed_download_domains: default_allowed_download_domains(),
        workflow: invoice_core::model::WorkflowPreferences::default(),
    }
}

fn open_ledger(db_path: &Path) -> (Option<Arc<Mutex<Ledger>>>, String) {
    if let Some(parent) = db_path.parent()
        && !parent.as_os_str().is_empty()
    {
        let _ = std::fs::create_dir_all(parent);
    }
    if let Ok(ledger) = Ledger::open(db_path) {
        return (
            Some(Arc::new(Mutex::new(ledger))),
            db_path.display().to_string(),
        );
    }
    let mem = Ledger::open_in_memory()
        .ok()
        .map(|l| Arc::new(Mutex::new(l)));
    (mem, ":memory:".to_string())
}

fn build_feishu_connectors(
    dotenv: &HashMap<String, String>,
    token_path: &Path,
    cfg: &AppConfig,
) -> (
    Option<Arc<dyn InvoiceSource>>,
    Option<Arc<dyn ApprovalProvider>>,
) {
    let Some(app_id) = env_or_dotenv(dotenv, "FEISHU_APP_ID") else {
        return (None, None);
    };
    let Some(app_secret) = env_or_dotenv(dotenv, "FEISHU_APP_SECRET") else {
        return (None, None);
    };
    let token: Option<OAuthToken> = std::fs::read_to_string(token_path)
        .ok()
        .and_then(|raw| serde_json::from_str(&raw).ok());
    if token.is_none() {
        return (None, None);
    }

    let auth = Arc::new(
        FeishuAuth::new(FeishuCredentials::new(app_id, app_secret), token)
            .with_token_path(token_path),
    );
    let mail: Arc<dyn InvoiceSource> = Arc::new(FeishuMailSource::new(
        Arc::clone(&auth),
        cfg.allowed_download_domains.clone(),
    ));
    let approval = match (
        env_or_dotenv(dotenv, "FEISHU_APPROVAL_CODE"),
        env_or_dotenv(dotenv, "FEISHU_USER_OPEN_ID"),
    ) {
        (Some(code), Some(open_id)) => {
            let prov: Arc<dyn ApprovalProvider> =
                Arc::new(FeishuApprovalProvider::new(auth, code, open_id));
            Some(prov)
        }
        _ => None,
    };
    (Some(mail), approval)
}

pub fn build_desktop_boot() -> DesktopBoot {
    let root = resolve_project_root();
    let dotenv = load_dotenv_map(&root.join(".env"));
    let cfg = load_app_config(&root.join("config/rules.yaml"));
    let (ledger, db_path) = open_ledger(&root.join("data/ledger.db"));

    let (mail_src, appr_prov) =
        build_feishu_connectors(&dotenv, &root.join("data/feishu_token.json"), &cfg);
    let has_feishu_mail = mail_src.is_some();
    let has_feishu_approval = appr_prov.is_some();

    let memories = ledger
        .as_ref()
        .and_then(|l| l.lock().ok())
        .and_then(|g| g.list_memories().ok())
        .unwrap_or_default();
    let skills_dir = root.join("skills");
    let skills: Vec<_> = SKILL_NAMES
        .iter()
        .filter_map(|name| load_skill(&skills_dir, name))
        .collect();

    let runtime = env_or_dotenv(&dotenv, "OPENAI_API_KEY").and_then(|api_key| {
        let ledger_arc = ledger.as_ref().map(Arc::clone)?;
        let api_base = env_or_dotenv(&dotenv, "OPENAI_API_BASE")
            .unwrap_or_else(|| "https://api.openai.com/v1".to_string());
        let model =
            env_or_dotenv(&dotenv, "OPENAI_MODEL").unwrap_or_else(|| "gpt-4o-mini".to_string());
        let llm = Arc::new(OpenAiCompatibleLlm::new(OpenAiConfig {
            api_base,
            api_key,
            model,
        }));
        let mut registry = ToolRegistry::new();
        register_builtin_tools(
            &mut registry,
            ledger_arc,
            &cfg,
            root.join("output"),
            mail_src,
            appr_prov,
        );
        Some(AgentRuntime::new(llm, registry))
    });

    let status = DesktopStatus {
        has_llm: runtime.is_some(),
        has_feishu_mail,
        has_feishu_approval,
        db_path,
    };

    DesktopBoot {
        ledger,
        runtime,
        session: Mutex::new(AgentSession::new(
            build_system_prompt(&memories, &skills),
            12,
        )),
        status,
    }
}
