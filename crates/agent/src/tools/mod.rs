pub mod action_tools;
pub mod ledger_tools;
pub mod mail_tools;

use std::sync::{Arc, Mutex};

use invoice_core::db::Ledger;
use invoice_core::model::{ApprovalProvider, InvoiceSource};

use crate::tool::ToolRegistry;
use action_tools::{ApprovalSubmitTool, ShowCardTool};
use ledger_tools::{DedupCheckTool, LedgerQueryTool, MemorySaveTool};
use mail_tools::{MailReadTool, MailSearchTool};

/// 注册全套内置 Agent-Native 原子工具（按已启用的外部连接器按需挂载）
pub fn register_builtin_tools(
    registry: &mut ToolRegistry,
    ledger: Arc<Mutex<Ledger>>,
    mail_source: Option<Arc<dyn InvoiceSource>>,
    approval_provider: Option<Arc<dyn ApprovalProvider>>,
) {
    registry.register(Arc::new(LedgerQueryTool::new(Arc::clone(&ledger))));
    registry.register(Arc::new(DedupCheckTool::new(Arc::clone(&ledger))));
    registry.register(Arc::new(MemorySaveTool::new(Arc::clone(&ledger))));
    registry.register(Arc::new(ShowCardTool));

    if let Some(src) = mail_source {
        registry.register(Arc::new(MailSearchTool::new(Arc::clone(&src))));
        registry.register(Arc::new(MailReadTool::new(src)));
    }
    if let Some(provider) = approval_provider {
        registry.register(Arc::new(ApprovalSubmitTool::new(ledger, provider)));
    }
}
