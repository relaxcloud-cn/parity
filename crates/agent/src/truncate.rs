use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::error::AgentError;
use crate::telemetry::redact_json;
use crate::tool::{AgentTool, ToolContext, ToolOutcome, ToolPermission, ToolSpec};

pub const DEFAULT_TOOL_MAX_LINES: usize = 80;
pub const DEFAULT_TOOL_MAX_BYTES: usize = 4 * 1024;
const MAX_ARTIFACT_READ_LINES: usize = 200;
const MAX_ARTIFACT_READ_BYTES: usize = 16 * 1024;

/// 财务与安全门禁工具输出永远保持完整、不参与自动截断
const NEVER_TRUNCATE_TOOLS: [&str; 5] = [
    "show_card",
    "dedup_check",
    "approval_submit",
    "ledger_upsert",
    "read_artifact",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TruncationLimit {
    pub max_lines: usize,
    pub max_bytes: usize,
}

impl Default for TruncationLimit {
    fn default() -> Self {
        Self {
            max_lines: DEFAULT_TOOL_MAX_LINES,
            max_bytes: DEFAULT_TOOL_MAX_BYTES,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TruncatedBy {
    Lines,
    Bytes,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TruncationResult {
    pub content: String,
    pub truncated: bool,
    pub truncated_by: Option<TruncatedBy>,
    pub total_lines: usize,
    pub total_bytes: usize,
    pub output_lines: usize,
    pub output_bytes: usize,
}

/// 安全的 UTF-8 字节前缀截断（永不在多字节字符中间切断）
fn slice_utf8_prefix(s: &str, max_bytes: usize) -> &str {
    if s.len() <= max_bytes {
        return s;
    }
    let mut end = 0;
    for (idx, ch) in s.char_indices() {
        if idx + ch.len_utf8() > max_bytes {
            break;
        }
        end = idx + ch.len_utf8();
    }
    &s[..end]
}

/// 安全的 UTF-8 字节后缀截断（永不在多字节字符中间切断）
fn slice_utf8_suffix(s: &str, max_bytes: usize) -> &str {
    if s.len() <= max_bytes {
        return s;
    }
    let min_start = s.len() - max_bytes;
    let start = s
        .char_indices()
        .map(|(idx, _)| idx)
        .find(|&idx| idx >= min_start)
        .unwrap_or(s.len());
    &s[start..]
}

/// 头部保留双阈值截断（适合邮件列表、账本列表、PDF 原文等结构化输出）
pub fn truncate_head(content: &str, limit: TruncationLimit) -> TruncationResult {
    let lines: Vec<&str> = content.lines().collect();
    let total_lines = lines.len();
    let total_bytes = content.len();

    if total_lines <= limit.max_lines && total_bytes <= limit.max_bytes {
        return TruncationResult {
            content: content.to_string(),
            truncated: false,
            truncated_by: None,
            total_lines,
            total_bytes,
            output_lines: total_lines,
            output_bytes: total_bytes,
        };
    }

    let mut out = Vec::new();
    let mut bytes = 0usize;
    let mut reason = TruncatedBy::Lines;

    for (idx, line) in lines.iter().enumerate() {
        if idx >= limit.max_lines {
            reason = TruncatedBy::Lines;
            break;
        }
        let add_bytes = line.len() + usize::from(!out.is_empty());
        if bytes + add_bytes > limit.max_bytes {
            reason = TruncatedBy::Bytes;
            if out.is_empty() {
                out.push(slice_utf8_prefix(line, limit.max_bytes));
            }
            break;
        }
        bytes += add_bytes;
        out.push(*line);
    }

    let joined = out.join("\n");
    let output_bytes = joined.len();
    TruncationResult {
        content: joined,
        truncated: true,
        truncated_by: Some(reason),
        total_lines,
        total_bytes,
        output_lines: out.len(),
        output_bytes,
    }
}

/// 尾部保留双阈值截断（适合命令日志与报错堆栈）
pub fn truncate_tail(content: &str, limit: TruncationLimit) -> TruncationResult {
    let lines: Vec<&str> = content.lines().collect();
    let total_lines = lines.len();
    let total_bytes = content.len();

    if total_lines <= limit.max_lines && total_bytes <= limit.max_bytes {
        return TruncationResult {
            content: content.to_string(),
            truncated: false,
            truncated_by: None,
            total_lines,
            total_bytes,
            output_lines: total_lines,
            output_bytes: total_bytes,
        };
    }

    let mut out = Vec::new();
    let mut bytes = 0usize;
    let mut reason = TruncatedBy::Lines;

    for line in lines.iter().rev() {
        if out.len() >= limit.max_lines {
            reason = TruncatedBy::Lines;
            break;
        }
        let add_bytes = line.len() + usize::from(!out.is_empty());
        if bytes + add_bytes > limit.max_bytes {
            reason = TruncatedBy::Bytes;
            if out.is_empty() {
                out.push(slice_utf8_suffix(line, limit.max_bytes));
            }
            break;
        }
        bytes += add_bytes;
        out.push(*line);
    }

    out.reverse();
    let joined = out.join("\n");
    let output_bytes = joined.len();
    TruncationResult {
        content: joined,
        truncated: true,
        truncated_by: Some(reason),
        total_lines,
        total_bytes,
        output_lines: out.len(),
        output_bytes,
    }
}

fn sanitize_id(raw: &str) -> String {
    raw.chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect()
}

/// 工具大输出落盘存储（支持 Agent 通过 `read_artifact` 按行或关键词按需恢复）
#[derive(Debug, Clone)]
pub struct ArtifactStore {
    root_dir: PathBuf,
    limit: TruncationLimit,
}

impl ArtifactStore {
    pub fn new(root_dir: impl Into<PathBuf>) -> Self {
        Self {
            root_dir: root_dir.into(),
            limit: TruncationLimit::default(),
        }
    }

    #[must_use]
    pub fn with_limit(mut self, limit: TruncationLimit) -> Self {
        self.limit = limit;
        self
    }

    pub fn root_dir(&self) -> &Path {
        &self.root_dir
    }

    /// 若工具返回超限则自动落盘并返回带 `artifact_id` 指针的截断摘要；否则原样返回
    pub fn offload_if_needed(
        &self,
        run_id: &str,
        call_id: &str,
        tool_name: &str,
        value: &Value,
    ) -> (String, Option<String>) {
        let serialized = serde_json::to_string_pretty(value).unwrap_or_else(|_| value.to_string());
        if NEVER_TRUNCATE_TOOLS.contains(&tool_name) {
            return (value.to_string(), None);
        }

        let trunc = truncate_head(&serialized, self.limit);
        if !trunc.truncated {
            return (value.to_string(), None);
        }

        let safe_run = sanitize_id(run_id);
        let safe_call = sanitize_id(call_id);
        let artifact_id = format!("{safe_run}/{safe_call}");
        let path = self
            .root_dir
            .join(&safe_run)
            .join(format!("{safe_call}.txt"));

        let redacted = serde_json::to_string_pretty(&redact_json(value))
            .unwrap_or_else(|_| serialized.clone());
        if let Some(parent) = path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        if fs::write(&path, &redacted).is_err() {
            return (trunc.content, None);
        }

        let envelope = json!({
            "truncated": true,
            "tool": tool_name,
            "artifact_id": artifact_id,
            "total_lines": trunc.total_lines,
            "total_bytes": trunc.total_bytes,
            "shown_lines": trunc.output_lines,
            "hint": "Output exceeded context budget and full content was saved. Call read_artifact(artifact_id, offset_line, limit_lines, grep) to inspect specific details.",
            "preview": trunc.content,
        });
        (envelope.to_string(), Some(artifact_id))
    }

    /// 安全按行 / 关键词读取已落盘的工具大输出（防路径穿越）
    pub fn read_slice(
        &self,
        artifact_id: &str,
        offset_line: usize,
        limit_lines: usize,
        grep: Option<&str>,
    ) -> Result<Value, String> {
        if artifact_id.is_empty()
            || artifact_id.contains("..")
            || artifact_id.starts_with('/')
            || artifact_id.contains('\\')
        {
            return Err("invalid artifact_id".to_string());
        }
        let path = self.root_dir.join(format!("{artifact_id}.txt"));
        let raw = fs::read_to_string(&path).map_err(|e| format!("artifact not found: {e}"))?;
        let all_lines: Vec<&str> = raw.lines().collect();
        let total_lines = all_lines.len();
        let capped_limit = limit_lines.clamp(1, MAX_ARTIFACT_READ_LINES);
        let start_idx = offset_line.saturating_sub(1);

        let matched: Vec<String> = if let Some(needle) = grep.filter(|s| !s.is_empty()) {
            let needle_lower = needle.to_ascii_lowercase();
            all_lines
                .iter()
                .enumerate()
                .filter(|(_, line)| line.to_ascii_lowercase().contains(&needle_lower))
                .skip(start_idx)
                .take(capped_limit)
                .map(|(i, line)| format!("{}: {line}", i + 1))
                .collect()
        } else {
            all_lines
                .iter()
                .enumerate()
                .skip(start_idx)
                .take(capped_limit)
                .map(|(i, line)| format!("{}: {line}", i + 1))
                .collect()
        };

        let joined = matched.join("\n");
        let bounded = truncate_head(
            &joined,
            TruncationLimit {
                max_lines: capped_limit,
                max_bytes: MAX_ARTIFACT_READ_BYTES,
            },
        );
        Ok(json!({
            "artifact_id": artifact_id,
            "total_lines": total_lines,
            "offset_line": start_idx + 1,
            "returned_lines": bounded.output_lines,
            "truncated": bounded.truncated,
            "content": bounded.content,
        }))
    }
}

/// 只读工具：允许 Agent 按行或关键词恢复被截断落盘的大输出
#[derive(Debug)]
pub struct ReadArtifactTool {
    store: Arc<ArtifactStore>,
}

impl ReadArtifactTool {
    pub fn new(store: Arc<ArtifactStore>) -> Self {
        Self { store }
    }
}

#[async_trait]
impl AgentTool for ReadArtifactTool {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: "read_artifact".to_string(),
            description: "读取之前因超长被落盘的工具原始输出片段，支持按行偏移与关键词过滤"
                .to_string(),
            permission: ToolPermission::ReadOnly,
            parameters_schema: json!({
                "type": "object",
                "properties": {
                    "artifact_id": { "type": "string" },
                    "offset_line": { "type": "integer", "minimum": 1, "default": 1 },
                    "limit_lines": { "type": "integer", "minimum": 1, "maximum": 200, "default": 80 },
                    "grep": { "type": "string", "description": "可选关键词过滤（不区分大小写）" }
                },
                "required": ["artifact_id"]
            }),
        }
    }

    async fn execute(
        &self,
        _tool_call_id: &str,
        args: Value,
        _ctx: &ToolContext,
    ) -> Result<ToolOutcome, AgentError> {
        let artifact_id = args
            .get("artifact_id")
            .and_then(Value::as_str)
            .ok_or_else(|| AgentError::ToolExecution {
                tool: "read_artifact".to_string(),
                message: "missing artifact_id".to_string(),
            })?;
        let offset = args
            .get("offset_line")
            .and_then(Value::as_u64)
            .and_then(|v| usize::try_from(v).ok())
            .unwrap_or(1);
        let limit = args
            .get("limit_lines")
            .and_then(Value::as_u64)
            .and_then(|v| usize::try_from(v).ok())
            .unwrap_or(80);
        let grep = args.get("grep").and_then(Value::as_str);

        let slice = self
            .store
            .read_slice(artifact_id, offset, limit, grep)
            .map_err(|message| AgentError::ToolExecution {
                tool: "read_artifact".to_string(),
                message,
            })?;
        Ok(ToolOutcome::Completed(slice))
    }
}
