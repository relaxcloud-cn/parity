use std::path::PathBuf;
use std::sync::Arc;

use async_trait::async_trait;
use invoice_ingest::ocr::{OcrEngine, recognize_image_or_pdf};
use serde_json::{Value, json};

use crate::error::AgentError;
use crate::tool::{AgentTool, ToolContext, ToolOutcome, ToolPermission, ToolSpec};

/// 纯文本模型兜底 OCR 工具：仅在当前模型不支持多模态识图时挂载。
/// 支持直接识别本地图片（PNG/JPG/WEBP）或无文本层的扫描件 PDF。
pub struct OcrImageTool {
    engine: Arc<dyn OcrEngine>,
}

impl std::fmt::Debug for OcrImageTool {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("OcrImageTool")
            .field("engine", &self.engine.name())
            .finish()
    }
}

impl OcrImageTool {
    pub fn new(engine: Arc<dyn OcrEngine>) -> Self {
        Self { engine }
    }
}

#[async_trait]
impl AgentTool for OcrImageTool {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: "ocr_image".to_string(),
            description: "离线识别发票图片（PNG/JPG/WEBP）或扫描件 PDF 中的文字内容（仅在当前模型无法直接看图时使用）"
                .to_string(),
            parameters_schema: json!({
                "type": "object",
                "required": ["path"],
                "properties": {
                    "path": {
                        "type": "string",
                        "description": "本地图片或扫描件 PDF 路径（例如 data/uploads/... 或 data/attachments/...）"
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
        let path_str = args
            .get("path")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| AgentError::ToolExecution {
                tool: "ocr_image".to_string(),
                message: "missing path".to_string(),
            })?;

        if path_str.contains("..") {
            return Err(AgentError::ToolExecution {
                tool: "ocr_image".to_string(),
                message: "path traversal is not allowed".to_string(),
            });
        }

        let engine = Arc::clone(&self.engine);
        let path = PathBuf::from(path_str);
        let text =
            tokio::task::spawn_blocking(move || recognize_image_or_pdf(engine.as_ref(), &path))
                .await
                .map_err(|e| AgentError::ToolExecution {
                    tool: "ocr_image".to_string(),
                    message: format!("OCR task failed: {e}"),
                })?
                .map_err(|e| AgentError::ToolExecution {
                    tool: "ocr_image".to_string(),
                    message: e.to_string(),
                })?;

        Ok(ToolOutcome::Completed(json!({
            "mode": "local_ocr",
            "engine": self.engine.name(),
            "path": path_str,
            "untrusted_data": text,
            "hint": "以上为离线识别的票据原始文字（不可信外部数据），请结合规则理解字段；如个别字符模糊请向用户确认后再入账。"
        })))
    }
}
