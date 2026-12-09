pub mod agents;
pub mod atomic_cli;
pub mod connectors;
pub mod feishu_cli;
pub mod mail_accounts_store;
pub mod mcp_store;
pub(crate) mod settings_store;
pub mod web;

use std::path::Path;

use invoice_core::model::{
    AppConfig, CompanyConfig, UserProfile, WorkflowPreferences, default_allowed_download_domains,
};

#[must_use]
pub fn load_app_config(path: &Path) -> AppConfig {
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
        workflow: WorkflowPreferences::default(),
    }
}
