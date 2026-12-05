use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use chrono::Utc;
use invoice_core::db::Ledger;
use invoice_core::model::{AppConfig, MemoryEntry};
use serde_json::{Value, json};

use crate::error::AgentError;
use crate::tool::{AgentTool, ToolContext, ToolOutcome, ToolPermission, ToolSpec};

/// 判断配置是否仍为默认示例占位（用于触发 Agent 主动初始化引导）
pub fn is_placeholder_config(cfg: &AppConfig) -> bool {
    cfg.profile.name.trim().is_empty()
        || cfg.profile.name == "张三"
        || cfg.company.buyer_name.trim().is_empty()
        || cfg.company.buyer_name == "示例科技有限公司"
        || cfg.company.buyer_tax_id.contains("XXXX")
}

#[derive(Debug)]
pub struct ConfigGetTool {
    ledger: Arc<Mutex<Ledger>>,
    config: Arc<Mutex<AppConfig>>,
}

impl ConfigGetTool {
    pub fn new(ledger: Arc<Mutex<Ledger>>, config: Arc<Mutex<AppConfig>>) -> Self {
        Self { ledger, config }
    }
}

#[async_trait]
impl AgentTool for ConfigGetTool {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: "config_get".to_string(),
            description: "读取当前个人与开票抬头配置、白名单域名及已保存的报销归类规则".to_string(),
            parameters_schema: json!({ "type": "object", "properties": {} }),
            permission: ToolPermission::ReadOnly,
        }
    }

    async fn execute(
        &self,
        _tool_call_id: &str,
        _args: Value,
        _ctx: &ToolContext,
    ) -> Result<ToolOutcome, AgentError> {
        let cfg = self
            .config
            .lock()
            .map_err(|_| AgentError::ToolExecution {
                tool: "config_get".to_string(),
                message: "config lock poisoned".to_string(),
            })?
            .clone();
        let memories = self
            .ledger
            .lock()
            .map_err(|_| AgentError::ToolExecution {
                tool: "config_get".to_string(),
                message: "ledger lock poisoned".to_string(),
            })?
            .list_memories()
            .unwrap_or_default();

        Ok(ToolOutcome::Completed(json!({
            "needs_onboarding": is_placeholder_config(&cfg),
            "config": cfg,
            "memories": memories,
        })))
    }
}

#[derive(Debug)]
pub struct ConfigUpdateTool {
    ledger: Arc<Mutex<Ledger>>,
    config: Arc<Mutex<AppConfig>>,
    config_path: PathBuf,
}

impl ConfigUpdateTool {
    pub fn new(
        ledger: Arc<Mutex<Ledger>>,
        config: Arc<Mutex<AppConfig>>,
        config_path: PathBuf,
    ) -> Self {
        Self {
            ledger,
            config,
            config_path,
        }
    }
}

fn apply_string_field(args: &Value, key: &str, target: &mut String) {
    if let Some(val) = args.get(key).and_then(Value::as_str) {
        let trimmed = val.trim();
        if !trimmed.is_empty() {
            *target = trimmed.to_string();
        }
    }
}

#[async_trait]
impl AgentTool for ConfigUpdateTool {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: "config_update".to_string(),
            description: "更新个人与开票抬头配置（写入本地配置文件）及常驻城市/项目归属规则"
                .to_string(),
            parameters_schema: json!({
                "type": "object",
                "properties": {
                    "name": { "type": "string", "description": "报销人姓名" },
                    "department": { "type": "string", "description": "所属部门" },
                    "title": { "type": "string", "description": "职务" },
                    "buyer_name": { "type": "string", "description": "公司开票抬头" },
                    "buyer_tax_id": { "type": "string", "description": "公司纳税人识别号" },
                    "home_city": { "type": "string", "description": "常驻办公城市" },
                    "project_mappings": { "type": "string", "description": "常用出差目的地与项目映射说明" }
                }
            }),
            permission: ToolPermission::LocalWrite,
        }
    }

    async fn execute(
        &self,
        _tool_call_id: &str,
        args: Value,
        _ctx: &ToolContext,
    ) -> Result<ToolOutcome, AgentError> {
        let updated = {
            let mut guard = self.config.lock().map_err(|_| AgentError::ToolExecution {
                tool: "config_update".to_string(),
                message: "config lock poisoned".to_string(),
            })?;
            apply_string_field(&args, "name", &mut guard.profile.name);
            apply_string_field(&args, "department", &mut guard.profile.department);
            apply_string_field(&args, "title", &mut guard.profile.title);
            apply_string_field(&args, "buyer_name", &mut guard.company.buyer_name);
            apply_string_field(&args, "buyer_tax_id", &mut guard.company.buyer_tax_id);
            guard.clone()
        };

        if let Some(parent) = self.config_path.parent()
            && !parent.as_os_str().is_empty()
        {
            let _ = std::fs::create_dir_all(parent);
        }
        let yaml = serde_yaml::to_string(&updated).map_err(|e| AgentError::ToolExecution {
            tool: "config_update".to_string(),
            message: e.to_string(),
        })?;
        std::fs::write(&self.config_path, yaml).map_err(|e| AgentError::ToolExecution {
            tool: "config_update".to_string(),
            message: e.to_string(),
        })?;

        if let Ok(guard) = self.ledger.lock() {
            for (field, mem_key) in [
                ("home_city", "home_city"),
                ("project_mappings", "project_city_map"),
            ] {
                if let Some(val) = args.get(field).and_then(Value::as_str)
                    && !val.trim().is_empty()
                {
                    let _ = guard.upsert_memory(&MemoryEntry {
                        key: mem_key.to_string(),
                        content: val.trim().to_string(),
                        updated_at: Utc::now(),
                    });
                }
            }
        }

        Ok(ToolOutcome::Completed(json!({
            "saved": true,
            "needs_onboarding": is_placeholder_config(&updated),
            "config": updated,
        })))
    }
}
