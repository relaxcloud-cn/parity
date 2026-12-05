pub mod action_tools;
pub mod file_tools;
pub mod ingest_tools;
pub mod ledger_tools;
pub mod mail_tools;

use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use invoice_core::db::Ledger;
use invoice_core::model::{AppConfig, ApprovalProvider, InvoiceSource};

use crate::tool::ToolRegistry;
use crate::truncate::{ArtifactStore, ReadArtifactTool};
use action_tools::{ApprovalSubmitTool, ShowCardTool};
use file_tools::{InspectFileTool, RenderPrintPacketTool};
use ingest_tools::{FetchUrlTool, LedgerUpsertTool};
use ledger_tools::{DedupCheckTool, LedgerQueryTool, MemorySaveTool};
use mail_tools::{MailReadTool, MailSearchTool};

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
    registry.register(Arc::new(LedgerUpsertTool::new(
        Arc::clone(&ledger),
        config.clone(),
    )));
    registry.register(Arc::new(DedupCheckTool::new(Arc::clone(&ledger))));
    registry.register(Arc::new(MemorySaveTool::new(Arc::clone(&ledger))));
    registry.register(Arc::new(InspectFileTool::new(config.clone())));
    registry.register(Arc::new(FetchUrlTool::new(
        config.allowed_download_domains.clone(),
        PathBuf::from("data/attachments"),
    )));
    registry.register(Arc::new(RenderPrintPacketTool::new(
        Arc::clone(&ledger),
        config.clone(),
        output_dir,
    )));
    registry.register(Arc::new(ShowCardTool));
    registry.register(Arc::new(ReadArtifactTool::new(Arc::new(
        ArtifactStore::new("data/artifacts"),
    ))));

    if let Some(src) = mail_source {
        registry.register(Arc::new(MailSearchTool::new(Arc::clone(&src))));
        registry.register(Arc::new(MailReadTool::new(src)));
    }
    if let Some(provider) = approval_provider {
        registry.register(Arc::new(ApprovalSubmitTool::new(ledger, provider)));
    }
}
