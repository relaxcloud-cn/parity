use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use chrono::Utc;
use invoice_core::db::Ledger;
use invoice_core::model::MemoryEntry;
use serde_json::{Value, json};

use crate::agui::{AgUiCard, CardType};
use crate::error::AgentError;
use crate::tool::{AgentTool, ToolContext, ToolOutcome, ToolPermission, ToolSpec};
use uuid::Uuid;

fn tool_err(tool: &str, message: impl Into<String>) -> AgentError {
    AgentError::ToolExecution {
        tool: tool.to_string(),
        message: message.into(),
    }
}

/// 习惯调教助理工具：新增或更新一条报销习惯，并同步标记对应待确认建议为已采纳
#[derive(Debug)]
pub struct SaveHabitTool {
    ledger: Arc<Mutex<Ledger>>,
}

impl SaveHabitTool {
    pub fn new(ledger: Arc<Mutex<Ledger>>) -> Self {
        Self { ledger }
    }
}

#[async_trait]
impl AgentTool for SaveHabitTool {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: "save_habit".to_string(),
            description: "新增或更新一条用户的个人报销习惯（实时热生效到工作台）。如果该条习惯来自某条待确认建议，可传入 replaces_suggestion_key 一并标为已采纳。".to_string(),
            parameters_schema: json!({
                "type": "object",
                "properties": {
                    "key": {
                        "type": "string",
                        "description": "英文下划线标识（如 home_city、office_location、home_location、overtime_taxi_window、project_city_map、dining_invoice_policy 或 travel_xxx）"
                    },
                    "content": {
                        "type": "string",
                        "description": "清晰、自然、业务化的中文习惯描述"
                    },
                    "replaces_suggestion_key": {
                        "type": "string",
                        "description": "可选：同时将某条待确认建议标记为已采纳"
                    }
                },
                "required": ["key", "content"]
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
        let key = args
            .get("key")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| tool_err("save_habit", "missing key"))?;
        let content = args
            .get("content")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| tool_err("save_habit", "missing content"))?;
        let replaces = args
            .get("replaces_suggestion_key")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty());

        let guard = self
            .ledger
            .lock()
            .map_err(|_| tool_err("save_habit", "ledger lock poisoned"))?;
        guard
            .upsert_memory(&MemoryEntry {
                key: key.to_string(),
                content: content.to_string(),
                updated_at: Utc::now(),
            })
            .map_err(|e| tool_err("save_habit", e.to_string()))?;
        let _ = guard.set_habit_suggestion_status(key, "accepted");
        if let Some(sug_key) = replaces {
            let _ = guard.set_habit_suggestion_status(sug_key, "accepted");
        }
        Ok(ToolOutcome::Completed(json!({
            "saved": true,
            "key": key,
            "content": content,
        })))
    }
}

/// 习惯调教助理工具：删除一条已记住的报销习惯
#[derive(Debug)]
pub struct DeleteHabitTool {
    ledger: Arc<Mutex<Ledger>>,
}

impl DeleteHabitTool {
    pub fn new(ledger: Arc<Mutex<Ledger>>) -> Self {
        Self { ledger }
    }
}

#[async_trait]
impl AgentTool for DeleteHabitTool {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: "delete_habit".to_string(),
            description: "删除一条已记住的报销习惯。".to_string(),
            parameters_schema: json!({
                "type": "object",
                "properties": {
                    "key": { "type": "string", "description": "要删除的习惯 key" }
                },
                "required": ["key"]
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
        let key = args
            .get("key")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| tool_err("delete_habit", "missing key"))?;
        let guard = self
            .ledger
            .lock()
            .map_err(|_| tool_err("delete_habit", "ledger lock poisoned"))?;
        let deleted = guard
            .delete_memory(key)
            .map_err(|e| tool_err("delete_habit", e.to_string()))?;
        Ok(ToolOutcome::Completed(
            json!({ "deleted": deleted, "key": key }),
        ))
    }
}

/// 习惯调教助理工具：忽略一条待确认建议
#[derive(Debug)]
pub struct DismissSuggestionTool {
    ledger: Arc<Mutex<Ledger>>,
}

impl DismissSuggestionTool {
    pub fn new(ledger: Arc<Mutex<Ledger>>) -> Self {
        Self { ledger }
    }
}

#[async_trait]
impl AgentTool for DismissSuggestionTool {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: "dismiss_suggestion".to_string(),
            description: "忽略一条待确认的后台发现建议，不再向用户展示。".to_string(),
            parameters_schema: json!({
                "type": "object",
                "properties": {
                    "key": { "type": "string", "description": "要忽略的建议 key" }
                },
                "required": ["key"]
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
        let key = args
            .get("key")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| tool_err("dismiss_suggestion", "missing key"))?;
        let guard = self
            .ledger
            .lock()
            .map_err(|_| tool_err("dismiss_suggestion", "ledger lock poisoned"))?;
        let updated = guard
            .set_habit_suggestion_status(key, "dismissed")
            .map_err(|e| tool_err("dismiss_suggestion", e.to_string()))?;
        Ok(ToolOutcome::Completed(
            json!({ "dismissed": updated, "key": key }),
        ))
    }
}

/// 习惯调教助理工具：向用户发起「报销习惯变更提案卡片」，等待用户点击确认后再落库
#[derive(Debug, Default)]
pub struct ProposeHabitChangesTool;

impl ProposeHabitChangesTool {
    pub fn new() -> Self {
        Self
    }
}

#[async_trait]
impl AgentTool for ProposeHabitChangesTool {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: "propose_habit_changes".to_string(),
            description: "生成一张「报销习惯调整确认卡」给用户确认（不会擅自修改数据库）。凡是涉及新增、修改、拆分、删除习惯或忽略建议，都必须调用此工具让用户勾选并确认。".to_string(),
            parameters_schema: json!({
                "type": "object",
                "properties": {
                    "summary": {
                        "type": "string",
                        "description": "一句话说明本次准备调整什么"
                    },
                    "changes": {
                        "type": "array",
                        "description": "待用户确认的变更列表",
                        "items": {
                            "type": "object",
                            "properties": {
                                "op": {
                                    "type": "string",
                                    "enum": ["upsert", "delete", "dismiss_suggestion"],
                                    "description": "upsert=新增或修改习惯，delete=删除已有习惯，dismiss_suggestion=忽略待确认建议"
                                },
                                "key": {
                                    "type": "string",
                                    "description": "英文下划线标识（如 home_city、office_location、overtime_taxi_window、client_visit_xxx、travel_xxx）"
                                },
                                "label": {
                                    "type": "string",
                                    "description": "面向用户的简短中文标题（如：客户拜访习惯、加班打车习惯）"
                                },
                                "content": {
                                    "type": "string",
                                    "description": "当 op=upsert 时必填：清晰自然的中文习惯内容"
                                },
                                "reason": {
                                    "type": "string",
                                    "description": "可选：简短说明为何这样调整"
                                }
                            },
                            "required": ["op", "key"]
                        }
                    }
                },
                "required": ["summary", "changes"]
            }),
            permission: ToolPermission::HitlCard,
        }
    }

    async fn execute(
        &self,
        tool_call_id: &str,
        args: Value,
        _ctx: &ToolContext,
    ) -> Result<ToolOutcome, AgentError> {
        let summary = args
            .get("summary")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("请确认以下报销习惯调整")
            .to_string();
        let changes = args
            .get("changes")
            .and_then(Value::as_array)
            .filter(|arr| !arr.is_empty())
            .ok_or_else(|| tool_err("propose_habit_changes", "changes must be a non-empty array"))?
            .clone();

        Ok(ToolOutcome::SuspendForCard(AgUiCard {
            card_id: format!("habit_prop_{}", Uuid::new_v4().simple()),
            tool_call_id: tool_call_id.to_string(),
            card_type: CardType::HabitChangeProposal,
            title: "确认报销习惯调整".to_string(),
            payload: json!({
                "summary": summary,
                "changes": changes,
            }),
        }))
    }
}
