use std::collections::HashMap;
use std::path::Path;

use invoice_connector_feishu::auth::OAuthToken;
use invoice_core::model::{AppConfig, WorkflowPreferences, default_allowed_download_domains};
use serde::{Deserialize, Serialize};

use crate::feishu_cli::{env_or_dotenv, upsert_dotenv};
use crate::mail_accounts_store::{
    MailAccountDto, MailAccountUpdate, load_mail_accounts, mail_accounts_path_from,
    save_mail_accounts_update, to_mail_account_dtos,
};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
#[allow(clippy::struct_excessive_bools)]
pub struct DesktopStatus {
    pub has_llm: bool,
    pub has_feishu_mail: bool,
    pub has_mail_source: bool,
    pub has_feishu_approval: bool,
    pub db_path: String,
    pub llm_model: String,
    pub vision_support: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FeishuSettingsDto {
    pub app_id: String,
    pub has_app_secret: bool,
    pub app_secret_masked: String,
    pub approval_code: String,
    pub user_open_id: String,
    pub token_expires_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LlmSettingsDto {
    pub api_base: String,
    pub model: String,
    pub has_api_key: bool,
    pub api_key_masked: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileSettingsDto {
    pub name: String,
    pub department: String,
    pub title: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanySettingsDto {
    pub buyer_name: String,
    pub buyer_tax_id: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsPayload {
    pub status: DesktopStatus,
    pub feishu: FeishuSettingsDto,
    pub mail_accounts: Vec<MailAccountDto>,
    pub llm: LlmSettingsDto,
    pub profile: ProfileSettingsDto,
    pub company: CompanySettingsDto,
    pub allowed_download_domains: Vec<String>,
    pub default_allowed_download_domains: Vec<String>,
    pub workflow: WorkflowPreferences,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FeishuSettingsUpdate {
    pub app_id: Option<String>,
    pub app_secret: Option<String>,
    pub approval_code: Option<String>,
    pub user_open_id: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LlmSettingsUpdate {
    pub api_base: Option<String>,
    pub model: Option<String>,
    pub api_key: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileSettingsUpdate {
    pub name: Option<String>,
    pub department: Option<String>,
    pub title: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanySettingsUpdate {
    pub buyer_name: Option<String>,
    pub buyer_tax_id: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkflowPreferencesUpdate {
    pub use_feishu_approval: Option<bool>,
    pub need_paper_sheet: Option<bool>,
    pub default_print_layout: Option<String>,
    pub default_print_interleaved: Option<bool>,
    pub default_fx_mode: Option<String>,
    pub enable_substitute_invoices: Option<bool>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateSettingsRequest {
    pub feishu: Option<FeishuSettingsUpdate>,
    pub mail_accounts: Option<Vec<MailAccountUpdate>>,
    pub llm: Option<LlmSettingsUpdate>,
    pub profile: Option<ProfileSettingsUpdate>,
    pub company: Option<CompanySettingsUpdate>,
    pub allowed_download_domains: Option<Vec<String>>,
    pub workflow: Option<WorkflowPreferencesUpdate>,
}

/// 敏感凭证脱敏展示（前端永不回传明文密钥）
pub fn mask_secret(secret: &str) -> String {
    let trimmed = secret.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    let chars: Vec<char> = trimmed.chars().collect();
    if chars.len() <= 8 {
        return "••••••••".to_string();
    }
    let prefix: String = chars[..4].iter().collect();
    let suffix: String = chars[chars.len() - 4..].iter().collect();
    format!("{prefix}••••{suffix}")
}

fn read_token_expiry(token_path: &Path) -> Option<String> {
    let raw = std::fs::read_to_string(token_path).ok()?;
    let token: OAuthToken = serde_json::from_str(&raw).ok()?;
    Some(token.expires_at.to_rfc3339())
}

pub fn build_settings_payload(
    dotenv: &HashMap<String, String>,
    cfg: &AppConfig,
    status: DesktopStatus,
    feishu_token_path: &Path,
) -> SettingsPayload {
    let app_secret = env_or_dotenv(dotenv, "FEISHU_APP_SECRET").unwrap_or_default();
    let api_key = env_or_dotenv(dotenv, "OPENAI_API_KEY").unwrap_or_default();
    let mail_path = mail_accounts_path_from(feishu_token_path);
    let mail_accounts = to_mail_account_dtos(&load_mail_accounts(&mail_path));

    SettingsPayload {
        status,
        feishu: FeishuSettingsDto {
            app_id: env_or_dotenv(dotenv, "FEISHU_APP_ID").unwrap_or_default(),
            has_app_secret: !app_secret.is_empty(),
            app_secret_masked: mask_secret(&app_secret),
            approval_code: env_or_dotenv(dotenv, "FEISHU_APPROVAL_CODE").unwrap_or_default(),
            user_open_id: env_or_dotenv(dotenv, "FEISHU_USER_OPEN_ID").unwrap_or_default(),
            token_expires_at: read_token_expiry(feishu_token_path),
        },
        mail_accounts,
        llm: LlmSettingsDto {
            api_base: env_or_dotenv(dotenv, "OPENAI_API_BASE")
                .unwrap_or_else(|| "https://api.openai.com/v1".to_string()),
            model: env_or_dotenv(dotenv, "OPENAI_MODEL")
                .unwrap_or_else(|| "gpt-4o-mini".to_string()),
            has_api_key: !api_key.is_empty(),
            api_key_masked: mask_secret(&api_key),
        },
        profile: ProfileSettingsDto {
            name: cfg.profile.name.clone(),
            department: cfg.profile.department.clone(),
            title: cfg.profile.title.clone(),
        },
        company: CompanySettingsDto {
            buyer_name: cfg.company.buyer_name.clone(),
            buyer_tax_id: cfg.company.buyer_tax_id.clone(),
        },
        allowed_download_domains: if cfg.allowed_download_domains.is_empty() {
            default_allowed_download_domains()
        } else {
            cfg.allowed_download_domains.clone()
        },
        default_allowed_download_domains: default_allowed_download_domains(),
        workflow: cfg.workflow.clone(),
    }
}

pub fn save_app_config(path: &Path, cfg: &AppConfig) -> anyhow::Result<()> {
    if let Some(parent) = path.parent()
        && !parent.as_os_str().is_empty()
    {
        std::fs::create_dir_all(parent)?;
    }
    let yaml = serde_yaml::to_string(cfg)?;
    std::fs::write(path, yaml)?;
    Ok(())
}

fn collect_env_updates<'a>(
    req: &'a UpdateSettingsRequest,
    updates: &mut Vec<(&'static str, &'a str)>,
) {
    if let Some(feishu) = &req.feishu {
        if let Some(v) = feishu.app_id.as_deref() {
            updates.push(("FEISHU_APP_ID", v.trim()));
        }
        if let Some(v) = feishu.app_secret.as_deref().map(str::trim)
            && !v.is_empty()
        {
            updates.push(("FEISHU_APP_SECRET", v));
        }
        if let Some(v) = feishu.approval_code.as_deref() {
            updates.push(("FEISHU_APPROVAL_CODE", v.trim()));
        }
        if let Some(v) = feishu.user_open_id.as_deref() {
            updates.push(("FEISHU_USER_OPEN_ID", v.trim()));
        }
    }
    if let Some(llm) = &req.llm {
        if let Some(v) = llm.api_base.as_deref() {
            updates.push(("OPENAI_API_BASE", v.trim()));
        }
        if let Some(v) = llm.model.as_deref() {
            updates.push(("OPENAI_MODEL", v.trim()));
        }
        if let Some(v) = llm.api_key.as_deref().map(str::trim)
            && !v.is_empty()
        {
            updates.push(("OPENAI_API_KEY", v));
        }
    }
}

pub fn apply_settings_update(
    env_file: &Path,
    config_path: &Path,
    feishu_token_path: &Path,
    cfg: &mut AppConfig,
    req: &UpdateSettingsRequest,
) -> anyhow::Result<()> {
    let mut env_updates = Vec::new();
    collect_env_updates(req, &mut env_updates);
    if !env_updates.is_empty() {
        upsert_dotenv(env_file, &env_updates)?;
    }

    if let Some(accounts) = &req.mail_accounts {
        let mail_path = mail_accounts_path_from(feishu_token_path);
        save_mail_accounts_update(&mail_path, accounts)?;
    }

    let mut cfg_dirty = false;
    if let Some(profile) = &req.profile {
        if let Some(v) = &profile.name {
            cfg.profile.name = v.trim().to_string();
        }
        if let Some(v) = &profile.department {
            cfg.profile.department = v.trim().to_string();
        }
        if let Some(v) = &profile.title {
            cfg.profile.title = v.trim().to_string();
        }
        cfg_dirty = true;
    }
    if let Some(company) = &req.company {
        if let Some(v) = &company.buyer_name {
            cfg.company.buyer_name = v.trim().to_string();
        }
        if let Some(v) = &company.buyer_tax_id {
            cfg.company.buyer_tax_id = v.trim().to_string();
        }
        cfg_dirty = true;
    }
    if let Some(domains) = &req.allowed_download_domains {
        cfg.allowed_download_domains = domains
            .iter()
            .map(|d| d.trim().to_string())
            .filter(|d| !d.is_empty())
            .collect();
        cfg_dirty = true;
    }
    if let Some(wf) = &req.workflow {
        apply_workflow_update(&mut cfg.workflow, wf);
        cfg_dirty = true;
    }
    if cfg_dirty {
        save_app_config(config_path, cfg)?;
    }
    Ok(())
}

fn apply_workflow_update(target: &mut WorkflowPreferences, update: &WorkflowPreferencesUpdate) {
    if let Some(v) = update.use_feishu_approval {
        target.use_feishu_approval = v;
    }
    if let Some(v) = update.need_paper_sheet {
        target.need_paper_sheet = v;
    }
    if let Some(v) = update.default_print_layout.as_deref()
        && matches!(v, "2-up" | "1-up")
    {
        target.default_print_layout = v.to_string();
    }
    if let Some(v) = update.default_print_interleaved {
        target.default_print_interleaved = v;
    }
    if let Some(v) = update.default_fx_mode.as_deref()
        && matches!(v, "rate" | "actual")
    {
        target.default_fx_mode = v.to_string();
    }
    if let Some(v) = update.enable_substitute_invoices {
        target.enable_substitute_invoices = v;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::feishu_cli::load_dotenv_map;
    use invoice_core::model::{CompanyConfig, UserProfile};

    #[test]
    fn mask_secret_hides_middle_and_short_values() {
        assert_eq!(mask_secret(""), "");
        assert_eq!(mask_secret("short"), "••••••••");
        assert_eq!(mask_secret("abcd123456wxyz"), "abcd••••wxyz");
    }

    #[test]
    fn upsert_dotenv_preserves_comments_and_other_keys() {
        let dir = std::env::temp_dir().join(format!("inv_dotenv_{}", std::process::id()));
        let env_path = dir.join(".env");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(&env_path, "# comment\nKEEP=1\nOPENAI_MODEL=old\n").unwrap();

        upsert_dotenv(
            &env_path,
            &[("OPENAI_MODEL", "new-model"), ("FEISHU_APP_ID", "app_123")],
        )
        .unwrap();

        let raw = std::fs::read_to_string(&env_path).unwrap();
        assert!(raw.contains("# comment"));
        assert!(raw.contains("KEEP=1"));
        let map = load_dotenv_map(&env_path);
        assert_eq!(
            map.get("OPENAI_MODEL").map(String::as_str),
            Some("new-model")
        );
        assert_eq!(
            map.get("FEISHU_APP_ID").map(String::as_str),
            Some("app_123")
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn apply_settings_update_keeps_existing_secret_when_blank() {
        let dir = std::env::temp_dir().join(format!("inv_cfg_{}", std::process::id()));
        let env_path = dir.join(".env");
        let cfg_path = dir.join("rules.yaml");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(&env_path, "OPENAI_API_KEY=existing_secret_val\n").unwrap();

        let mut cfg = AppConfig {
            profile: UserProfile {
                name: "张三".to_string(),
                department: "技术部".to_string(),
                title: "工程师".to_string(),
            },
            company: CompanyConfig {
                buyer_name: "示例科技有限公司".to_string(),
                buyer_tax_id: "91110000XXXXXXXXXX".to_string(),
            },
            allowed_download_domains: vec!["jss.com.cn".to_string()],
            workflow: WorkflowPreferences::default(),
        };

        let req = UpdateSettingsRequest {
            llm: Some(LlmSettingsUpdate {
                api_base: Some("http://127.0.0.1:3425/v1".to_string()),
                model: Some("demo-model".to_string()),
                api_key: Some(String::new()),
            }),
            profile: Some(ProfileSettingsUpdate {
                name: Some("李四".to_string()),
                department: None,
                title: None,
            }),
            ..Default::default()
        };

        let token_path = dir.join("feishu_token.json");
        apply_settings_update(&env_path, &cfg_path, &token_path, &mut cfg, &req).unwrap();
        let map = load_dotenv_map(&env_path);
        assert_eq!(
            map.get("OPENAI_API_KEY").map(String::as_str),
            Some("existing_secret_val")
        );
        assert_eq!(cfg.profile.name, "李四");
        assert!(cfg_path.is_file());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
