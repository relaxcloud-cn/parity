use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;

use invoice_core::model::{AppConfig, ApprovalProvider, InvoiceSource};
use serde::Serialize;

use crate::feishu_cli::{build_feishu_connectors, env_or_dotenv};
use crate::mail_accounts_store::{build_generic_mail_sources, mail_accounts_path_from};

/// 外部连接器目录项（供 UI、CLI 与未来扩展连接器自描述）
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectorDescriptor {
    pub id: &'static str,
    pub name: &'static str,
    pub kind: &'static str,
    pub status: &'static str,
    pub description: &'static str,
}

/// 统一装配后的连接器集合（隔离具体供应商实现，按配置按需挂载）
pub struct ConnectorBundle {
    pub mail_sources: Vec<Arc<dyn InvoiceSource>>,
    pub has_feishu_mail: bool,
    pub approval_provider: Option<Arc<dyn ApprovalProvider>>,
    pub approval_provider_id: Option<&'static str>,
    pub descriptors: Vec<ConnectorDescriptor>,
}

impl std::fmt::Debug for ConnectorBundle {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ConnectorBundle")
            .field("mail_source_count", &self.mail_sources.len())
            .field("has_feishu_mail", &self.has_feishu_mail)
            .field("approval_provider_id", &self.approval_provider_id)
            .field("descriptors", &self.descriptors)
            .finish_non_exhaustive()
    }
}

fn resolve_approval_provider_pref(
    dotenv: &HashMap<String, String>,
    cfg: &AppConfig,
) -> Option<String> {
    if let Some(raw) = env_or_dotenv(dotenv, "APPROVAL_PROVIDER") {
        let normalized = raw.trim().to_ascii_lowercase();
        if normalized.is_empty() || normalized == "none" || normalized == "off" {
            return None;
        }
        return Some(normalized);
    }
    if cfg.workflow.use_feishu_approval {
        Some("feishu".to_string())
    } else {
        None
    }
}

/// 统一连接器注册表入口：按配置按需装配通用邮箱（IMAP/POP3）与可选审批/协同连接器。
///
/// 后续接入钉钉、企业微信或自建 OA 时，仅需在此注册新的 `ApprovalProvider` / `InvoiceSource`，
/// 上层 Agent Runtime、Web API 与桌面工作台无需改动。
#[allow(clippy::implicit_hasher)]
pub fn build_connectors(
    dotenv: &HashMap<String, String>,
    token_path: &Path,
    cfg: &AppConfig,
) -> ConnectorBundle {
    let mail_path = mail_accounts_path_from(token_path);
    let generic_mail = build_generic_mail_sources(&mail_path, cfg);
    let has_generic_mail = !generic_mail.is_empty();

    let (feishu_mail, raw_feishu_approval) = build_feishu_connectors(dotenv, token_path, cfg);
    let has_feishu_mail = feishu_mail.is_some();

    let mut mail_sources = Vec::with_capacity(generic_mail.len() + usize::from(has_feishu_mail));
    if let Some(src) = feishu_mail {
        mail_sources.push(src);
    }
    mail_sources.extend(generic_mail);

    let desired_approval = resolve_approval_provider_pref(dotenv, cfg);
    let (approval_provider, approval_provider_id) = match desired_approval.as_deref() {
        Some("feishu") => {
            let id = raw_feishu_approval.as_ref().map(|_| "feishu");
            (raw_feishu_approval, id)
        }
        _ => (None, None),
    };

    let descriptors = vec![
        ConnectorDescriptor {
            id: "mail_imap_pop3",
            name: "通用邮箱 (IMAP / POP3)",
            kind: "mail",
            status: if has_generic_mail {
                "connected"
            } else {
                "available"
            },
            description: "支持 QQ、163、Gmail、Outlook 及任意企业 IMAP/POP3 邮箱收票",
        },
        ConnectorDescriptor {
            id: "feishu",
            name: "飞书协同（邮箱 & 审批）",
            kind: "workspace",
            status: if has_feishu_mail || approval_provider_id == Some("feishu") {
                "connected"
            } else {
                "available"
            },
            description: "可选连接飞书邮箱收票与飞书报销审批模板提交",
        },
        ConnectorDescriptor {
            id: "dingtalk",
            name: "钉钉审批",
            kind: "approval",
            status: "planned",
            description: "基于 ApprovalProvider Trait 预留的钉钉审批连接器扩展位",
        },
        ConnectorDescriptor {
            id: "wecom",
            name: "企业微信审批",
            kind: "approval",
            status: "planned",
            description: "基于 ApprovalProvider Trait 预留的企业微信审批连接器扩展位",
        },
    ];

    ConnectorBundle {
        mail_sources,
        has_feishu_mail,
        approval_provider,
        approval_provider_id,
        descriptors,
    }
}

/// 仅按需装配当前启用的审批连接器（供审批预览/提交/撤回路由使用）
#[allow(clippy::implicit_hasher)]
pub fn build_approval_provider(
    dotenv: &HashMap<String, String>,
    token_path: &Path,
    cfg: &AppConfig,
) -> Option<Arc<dyn ApprovalProvider>> {
    build_connectors(dotenv, token_path, cfg).approval_provider
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::load_app_config;

    #[test]
    fn approval_provider_env_none_disables_external_approval() {
        let mut dotenv = HashMap::new();
        dotenv.insert("APPROVAL_PROVIDER".to_string(), "none".to_string());
        let cfg = load_app_config(Path::new("/nonexistent/rules.yaml"));
        assert_eq!(resolve_approval_provider_pref(&dotenv, &cfg), None);
    }

    #[test]
    fn build_connectors_returns_descriptors_without_external_credentials() {
        let dotenv = HashMap::new();
        let cfg = load_app_config(Path::new("/nonexistent/rules.yaml"));
        let bundle = build_connectors(&dotenv, Path::new("/tmp/no_feishu_token.json"), &cfg);
        assert!(bundle.approval_provider.is_none());
        assert_eq!(bundle.descriptors.len(), 4);
        assert_eq!(bundle.descriptors[0].id, "mail_imap_pop3");
        assert_eq!(bundle.descriptors[1].id, "feishu");
    }
}
