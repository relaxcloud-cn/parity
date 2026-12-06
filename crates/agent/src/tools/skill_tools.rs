use std::path::PathBuf;

use async_trait::async_trait;
use serde_json::{Value, json};

use crate::error::AgentError;
use crate::skills::{discover_skill_catalog, load_skill_detail};
use crate::tool::{AgentTool, ToolContext, ToolOutcome, ToolPermission, ToolSpec};

/// 渐进式披露（Layer 2）只读工具：仅在命中特定业务场景时按需加载 `skills/<name>/SKILL.md` 全文与脚本清单
#[derive(Debug)]
pub struct LoadSkillTool {
    skills_root: PathBuf,
}

impl LoadSkillTool {
    pub fn new(skills_root: PathBuf) -> Self {
        Self { skills_root }
    }
}

#[async_trait]
impl AgentTool for LoadSkillTool {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: "load_skill".to_string(),
            description: "按需加载指定领域技能的完整操作剧本（SKILL.md）及配套脚本路径；仅在当前任务命中对应技能目录项时调用。"
                .to_string(),
            parameters_schema: json!({
                "type": "object",
                "required": ["name"],
                "properties": {
                    "name": {
                        "type": "string",
                        "description": "技能目录名称，例如 reconcile-and-pack / railway-12306 / ride-hailing-pairing / foreign-receipts / batch-kickoff"
                    }
                }
            }),
            permission: ToolPermission::ReadOnly,
        }
    }

    async fn execute(
        &self,
        _tool_call_id: &str,
        args: Value,
        _ctx: &ToolContext,
    ) -> Result<ToolOutcome, AgentError> {
        let name = args
            .get("name")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| AgentError::ToolExecution {
                tool: "load_skill".to_string(),
                message: "missing skill name".to_string(),
            })?;

        if let Some((content, scripts)) = load_skill_detail(&self.skills_root, name) {
            return Ok(ToolOutcome::Completed(json!({
                "name": name,
                "content": content,
                "scripts": scripts,
            })));
        }

        let available: Vec<String> = discover_skill_catalog(&self.skills_root)
            .into_iter()
            .map(|s| s.name)
            .collect();
        Ok(ToolOutcome::Completed(json!({
            "error": format!("skill '{name}' not found"),
            "available_skills": available,
        })))
    }
}
