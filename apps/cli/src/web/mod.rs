pub(crate) mod artifacts;
pub(crate) mod batch;
pub(crate) mod card_actions;
mod card_ledger;
pub mod embedded;
pub(crate) mod feishu_approvals;
pub(crate) mod feishu_onboarding;
pub(crate) mod habit_agent;
pub(crate) mod habit_chat;
pub(crate) mod habit_dedup;
pub(crate) mod hub;
pub(crate) mod inbox;
pub(crate) mod inbox_chat;
pub(crate) mod invoices;
pub(crate) mod kickoff;
pub(crate) mod ledger_stats;
pub(crate) mod ledger_stats_dto;
pub(crate) mod llm_discover;
pub(crate) mod mcp_api;
pub(crate) mod print;
pub(crate) mod print_booklet;
pub(crate) mod rules;
pub(crate) mod server;
pub(crate) mod session;
pub(crate) mod settings_api;
pub(crate) mod sse_helper;
pub(crate) mod state;
pub(crate) mod storage_cleanup;
pub(crate) mod storage_stats;
pub(crate) mod stream;
pub(crate) mod uploads;
pub(crate) mod usage;

pub use embedded::{
    ensure_runtime_assets, ensure_skill_dir_populated, run_web_server, start_embedded_server,
    start_embedded_server_in_dir,
};
pub use state::WebServerConfig;
