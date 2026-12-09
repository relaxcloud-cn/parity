pub mod action_tools;
pub mod approval_history_tools;
pub mod approval_reopen_tool;
pub mod card_binding;
mod card_normalize;
pub mod codemode_tool;
pub mod config_tools;
pub mod feishu_auth;
pub mod file_tools;
pub mod fx_tools;
pub mod habit_tools;
mod ingest_merge;
pub mod ingest_tools;
pub mod ledger_tools;
pub mod mail_tools;
pub mod ocr_tools;
pub mod rail_tools;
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
use approval_reopen_tool::ApprovalReopenTool;
pub use codemode_tool::{CodemodeTool, register_codemode_tool};
use config_tools::{ConfigGetTool, ConfigUpdateTool};
use file_tools::{InspectFileTool, RenderPrintPacketTool};
use fx_tools::FxConvertTool;
use ingest_tools::{FetchUrlTool, LedgerUpsertTool};
use ledger_tools::{DedupCheckTool, LedgerQueryTool, MemorySaveTool};
use mail_tools::{MailListAccountsTool, MailReadTool, MailSearchTool};
use ocr_tools::OcrImageTool;
use rail_tools::RailRouteLookupTool;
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
    if config.workflow.enable_substitute_invoices {
        registry.register(Arc::new(SubstitutePairTool::new(Arc::clone(&ledger))));
    }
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
    registry.register(Arc::new(ShowCardTool::with_ledger(Arc::clone(&ledger))));
    registry.register(Arc::new(LoadSkillTool::new(PathBuf::from("skills"))));
    registry.register(Arc::new(RunSkillScriptTool::new(PathBuf::from("skills"))));
    registry.register(Arc::new(WebSearchTool::new()));
    registry.register(Arc::new(RailRouteLookupTool::new()));
    registry.register(Arc::new(ReadArtifactTool::new(Arc::new(
        ArtifactStore::new("data/artifacts"),
    ))));

    if let Some(src) = mail_source {
        register_mail_sources(registry, vec![src]);
    }
    if let Some(provider) = approval_provider {
        registry.register(Arc::new(ApprovalHistorySyncTool::new(
            Arc::clone(&ledger),
            Arc::clone(&provider),
        )));
        registry.register(Arc::new(ApprovalTemplateInspectTool::new_optional(Some(
            Arc::clone(&provider),
        ))));
        registry.register(Arc::new(ApprovalReopenTool::new(
            Arc::clone(&ledger),
            Some(Arc::clone(&provider)),
        )));
        registry.register(Arc::new(ApprovalSubmitTool::new(ledger, provider)));
    } else {
        registry.register(Arc::new(ApprovalReopenTool::new(ledger, None)));
    }
}

/// 注册多邮箱来源工具（支持飞书企业邮箱 + 多个 IMAP/POP3 邮箱聚合检索与自动路由）
pub fn register_mail_sources(registry: &mut ToolRegistry, sources: Vec<Arc<dyn InvoiceSource>>) {
    if sources.is_empty() {
        return;
    }
    registry.register(Arc::new(MailListAccountsTool::new(sources.clone())));
    registry.register(Arc::new(MailSearchTool::new_multi(sources.clone())));
    registry.register(Arc::new(MailReadTool::new_multi(sources)));
}

/// 仅在当前模型不支持多模态识图时挂载本地 OCR 兜底：
/// 1) 替换 `inspect_file` 为带离线 OCR 兜底的版本（扫描件 PDF / 图片透明直出文字）；
/// 2) 注册 `ocr_image` 工具供按需识别本地图片。
pub fn register_ocr_fallback_tools(
    registry: &mut ToolRegistry,
    config: &AppConfig,
    ocr_engine: Arc<dyn invoice_ingest::ocr::OcrEngine>,
) {
    registry.register(Arc::new(
        InspectFileTool::new(config.clone()).with_ocr_engine(Arc::clone(&ocr_engine)),
    ));
    registry.register(Arc::new(OcrImageTool::new(ocr_engine)));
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
