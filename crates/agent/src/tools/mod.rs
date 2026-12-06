pub mod action_tools;
pub mod approval_history_tools;
pub mod config_tools;
pub mod file_tools;
pub mod fx_tools;
pub mod habit_tools;
pub mod ingest_tools;
pub mod ledger_tools;
pub mod mail_tools;
pub mod search_tools;
pub mod skill_tools;
pub mod substitute_tools;

use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use invoice_core::db::Ledger;
use invoice_core::model::{AppConfig, ApprovalProvider, InvoiceSource};

use crate::tool::ToolRegistry;
use crate::truncate::{ArtifactStore, ReadArtifactTool};
use action_tools::{ApprovalSubmitTool, ShowCardTool};
use approval_history_tools::{
    ApprovalHistoryQueryTool, ApprovalHistorySyncTool, ApprovalTemplateInspectTool,
};
use config_tools::{ConfigGetTool, ConfigUpdateTool};
use file_tools::{InspectFileTool, RenderPrintPacketTool};
use fx_tools::FxConvertTool;
use ingest_tools::{FetchUrlTool, LedgerUpsertTool};
use ledger_tools::{DedupCheckTool, LedgerQueryTool, MemorySaveTool};
use mail_tools::{MailReadTool, MailSearchTool};
use search_tools::WebSearchTool;
use skill_tools::{LoadSkillTool, RunSkillScriptTool};
use substitute_tools::SubstitutePairTool;

/// 注册全套内置 Agent-Native 原子工具（按已启用的外部连接器按需挂载）
pub fn register_builtin_tools(
    registry: &mut ToolRegistry,
    ledger: Arc<Mutex<Ledger>>,
    config: &AppConfig,
    output_dir: PathBuf,
    mail_source: Option<Arc<dyn InvoiceSource>>,
    approval_provider: Option<Arc<dyn ApprovalProvider>>,
) {
    registry.register(Arc::new(LedgerQueryTool::new(Arc::clone(&ledger))));
    registry.register(Arc::new(ApprovalHistoryQueryTool::new(Arc::clone(&ledger))));
    registry.register(Arc::new(LedgerUpsertTool::new(
        Arc::clone(&ledger),
        config.clone(),
    )));
    registry.register(Arc::new(SubstitutePairTool::new(Arc::clone(&ledger))));
    registry.register(Arc::new(DedupCheckTool::new(Arc::clone(&ledger))));
    registry.register(Arc::new(FxConvertTool::new(Arc::clone(&ledger))));
    registry.register(Arc::new(MemorySaveTool::new(Arc::clone(&ledger))));
    registry.register(Arc::new(InspectFileTool::new(config.clone())));
    if !config.allowed_download_domains.is_empty() {
        registry.register(Arc::new(FetchUrlTool::new(
            config.allowed_download_domains.clone(),
            PathBuf::from("data/attachments"),
        )));
    }
    registry.register(Arc::new(RenderPrintPacketTool::new(
        Arc::clone(&ledger),
        config.clone(),
        output_dir,
    )));
    registry.register(Arc::new(ShowCardTool));
    registry.register(Arc::new(LoadSkillTool::new(PathBuf::from("skills"))));
    registry.register(Arc::new(RunSkillScriptTool::new(PathBuf::from("skills"))));
    registry.register(Arc::new(WebSearchTool::new()));
    registry.register(Arc::new(ReadArtifactTool::new(Arc::new(
        ArtifactStore::new("data/artifacts"),
    ))));

    if let Some(src) = mail_source {
        registry.register(Arc::new(MailSearchTool::new(Arc::clone(&src))));
        registry.register(Arc::new(MailReadTool::new(src)));
    }
    if let Some(provider) = approval_provider {
        registry.register(Arc::new(ApprovalHistorySyncTool::new(
            Arc::clone(&ledger),
            Arc::clone(&provider),
        )));
        registry.register(Arc::new(ApprovalTemplateInspectTool::new_optional(Some(
            Arc::clone(&provider),
        ))));
        registry.register(Arc::new(ApprovalSubmitTool::new(ledger, provider)));
    }
}

/// 注册 Agent-Native 配置读写工具（支持 Agent 通过对话或 `profile_setup` 卡片修改抬头与归类规则）
pub fn register_config_tools(
    registry: &mut ToolRegistry,
    ledger: Arc<Mutex<Ledger>>,
    config: Arc<Mutex<AppConfig>>,
    config_path: PathBuf,
) {
    registry.register(Arc::new(ConfigGetTool::new(
        Arc::clone(&ledger),
        Arc::clone(&config),
    )));
    registry.register(Arc::new(ConfigUpdateTool::new(ledger, config, config_path)));
}
