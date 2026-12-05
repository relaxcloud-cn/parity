use std::fs::OpenOptions;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use chrono::Utc;
use serde::Serialize;
use serde_json::{Value, json};

use crate::error::AgentError;
use crate::tool::ToolCall;

const SENSITIVE_KEYS: [&str; 6] = [
    "token",
    "secret",
    "api_key",
    "apikey",
    "password",
    "authorization",
];

/// 递归脱敏 JSON 中的敏感字段（绝不把密钥、token 写入日志或轨迹）
pub fn redact_json(val: &Value) -> Value {
    match val {
        Value::Object(map) => {
            let mut out = serde_json::Map::new();
            for (k, v) in map {
                let lower = k.to_ascii_lowercase();
                if SENSITIVE_KEYS.iter().any(|s| lower.contains(s)) {
                    out.insert(k.clone(), Value::String("[REDACTED]".to_string()));
                } else {
                    out.insert(k.clone(), redact_json(v));
                }
            }
            Value::Object(out)
        }
        Value::Array(arr) => Value::Array(arr.iter().map(redact_json).collect()),
        other => other.clone(),
    }
}

fn preview_text(s: &str, max_chars: usize) -> String {
    if s.chars().count() <= max_chars {
        s.to_string()
    } else {
        let head: String = s.chars().take(max_chars).collect();
        format!("{head}...")
    }
}

fn now_rfc3339_ms() -> String {
    Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}

/// 对齐 `CrowdStrike` / ECS 风格的结构化日志条目（单行 NDJSON，便于 Agent 用 jq/rg 秒级排障）
#[derive(Debug, Clone, Serialize)]
pub struct StructuredLog<'a> {
    #[serde(rename = "@timestamp")]
    pub timestamp: String,
    pub log: LogMeta<'a>,
    pub event: EventMeta<'a>,
    pub trace: TraceMeta<'a>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<ErrorMeta<'a>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub details: Option<Value>,
    pub message: &'a str,
}

#[derive(Debug, Clone, Copy, Serialize)]
pub struct LogMeta<'a> {
    pub level: &'a str,
}

#[derive(Debug, Clone, Copy, Serialize)]
pub struct EventMeta<'a> {
    pub kind: &'a str,
    pub category: &'a str,
    pub action: &'a str,
    pub outcome: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub duration_ms: Option<u64>,
}

#[derive(Debug, Clone, Copy, Serialize)]
pub struct TraceMeta<'a> {
    pub run_id: &'a str,
    pub thread_id: &'a str,
    pub step: usize,
}

#[derive(Debug, Clone, Copy, Serialize)]
pub struct ErrorMeta<'a> {
    pub code: &'a str,
    pub message: &'a str,
}

/// 统一管理程序结构化日志（`invoice-agent.jsonl`）与按次隔离的 Agent 轨迹（`traces/<run_id>.jsonl`）
#[derive(Debug)]
pub struct TelemetrySink {
    log_file: PathBuf,
    traces_dir: PathBuf,
    write_lock: Mutex<()>,
}

impl TelemetrySink {
    pub fn new(log_file: impl Into<PathBuf>, traces_dir: impl Into<PathBuf>) -> Self {
        Self {
            log_file: log_file.into(),
            traces_dir: traces_dir.into(),
            write_lock: Mutex::new(()),
        }
    }

    pub fn trace_path(&self, run_id: &str) -> PathBuf {
        self.traces_dir.join(format!("{run_id}.jsonl"))
    }

    pub fn log_path(&self) -> &Path {
        &self.log_file
    }

    pub fn record_log(&self, entry: &StructuredLog<'_>) {
        if let Ok(line) = serde_json::to_string(entry) {
            self.append_line(&self.log_file, &line);
        }
    }

    pub fn record_trace(&self, trace: TraceMeta<'_>, event_type: &str, payload: &Value) {
        let record = json!({
            "@timestamp": now_rfc3339_ms(),
            "run_id": trace.run_id,
            "thread_id": trace.thread_id,
            "step": trace.step,
            "event_type": event_type,
            "payload": redact_json(payload),
        });
        if let Ok(line) = serde_json::to_string(&record) {
            self.append_line(&self.trace_path(trace.run_id), &line);
        }
    }

    pub fn log_run_start(&self, trace: TraceMeta<'_>, user_input: &str, max_steps: usize) {
        self.record_trace(
            trace,
            "run_start",
            &json!({ "user_input": user_input, "max_steps": max_steps }),
        );
        self.record_log(&StructuredLog {
            timestamp: now_rfc3339_ms(),
            log: LogMeta { level: "info" },
            event: EventMeta {
                kind: "event",
                category: "agent",
                action: "run_start",
                outcome: "started",
                duration_ms: None,
            },
            trace,
            error: None,
            details: Some(json!({ "max_steps": max_steps })),
            message: "agent run started",
        });
    }

    pub fn log_run_end(&self, trace: TraceMeta<'_>, outcome: &str) {
        self.record_trace(trace, "run_end", &json!({ "outcome": outcome }));
        self.record_log(&StructuredLog {
            timestamp: now_rfc3339_ms(),
            log: LogMeta { level: "info" },
            event: EventMeta {
                kind: "event",
                category: "agent",
                action: "run_end",
                outcome,
                duration_ms: None,
            },
            trace,
            error: None,
            details: None,
            message: "agent run finished",
        });
    }

    pub fn log_llm_step(
        &self,
        trace: TraceMeta<'_>,
        duration_ms: u64,
        content: Option<&str>,
        calls: &[ToolCall],
    ) {
        let call_names: Vec<&str> = calls.iter().map(|c| c.name.as_str()).collect();
        self.record_trace(
            trace,
            "llm_step",
            &json!({
                "duration_ms": duration_ms,
                "content_preview": content.map(|c| preview_text(c, 240)),
                "tool_calls": calls,
            }),
        );
        self.record_log(&StructuredLog {
            timestamp: now_rfc3339_ms(),
            log: LogMeta { level: "info" },
            event: EventMeta {
                kind: "event",
                category: "agent",
                action: "llm_complete",
                outcome: "success",
                duration_ms: Some(duration_ms),
            },
            trace,
            error: None,
            details: Some(json!({ "tool_calls": call_names })),
            message: "llm completion step finished",
        });
    }

    pub fn log_tool_ok(
        &self,
        trace: TraceMeta<'_>,
        call: &ToolCall,
        duration_ms: u64,
        outcome_kind: &str,
        result: &Value,
    ) {
        self.record_trace(
            trace,
            "tool_result",
            &json!({
                "tool": call.name,
                "call_id": call.id,
                "duration_ms": duration_ms,
                "outcome": outcome_kind,
                "args": redact_json(&call.arguments),
                "result_preview": preview_text(&redact_json(result).to_string(), 600),
            }),
        );
        self.record_log(&StructuredLog {
            timestamp: now_rfc3339_ms(),
            log: LogMeta { level: "info" },
            event: EventMeta {
                kind: "event",
                category: "tool",
                action: "tool_dispatch",
                outcome: "success",
                duration_ms: Some(duration_ms),
            },
            trace,
            error: None,
            details: Some(json!({ "tool": call.name, "outcome_kind": outcome_kind })),
            message: "tool executed",
        });
    }

    pub fn log_tool_err(
        &self,
        trace: TraceMeta<'_>,
        call: &ToolCall,
        duration_ms: u64,
        err: &AgentError,
    ) {
        let (kind, category, outcome, code) = match err {
            AgentError::InvalidApprovalToken => {
                ("alert", "security", "blocked", "INVALID_APPROVAL_TOKEN")
            }
            AgentError::ToolNotFound(_) => ("event", "tool", "failure", "TOOL_NOT_FOUND"),
            _ => ("event", "tool", "failure", "TOOL_EXECUTION_ERROR"),
        };
        let msg = err.to_string();
        self.record_trace(
            trace,
            "tool_error",
            &json!({
                "tool": call.name,
                "call_id": call.id,
                "duration_ms": duration_ms,
                "error_code": code,
                "error": msg,
                "args": redact_json(&call.arguments),
            }),
        );
        self.record_log(&StructuredLog {
            timestamp: now_rfc3339_ms(),
            log: LogMeta {
                level: if kind == "alert" { "warn" } else { "error" },
            },
            event: EventMeta {
                kind,
                category,
                action: "tool_dispatch",
                outcome,
                duration_ms: Some(duration_ms),
            },
            trace,
            error: Some(ErrorMeta {
                code,
                message: &msg,
            }),
            details: Some(json!({ "tool": call.name })),
            message: "tool execution failed or blocked",
        });
    }

    pub fn log_run_error(&self, trace: TraceMeta<'_>, code: &str, msg: &str) {
        self.record_log(&StructuredLog {
            timestamp: now_rfc3339_ms(),
            log: LogMeta { level: "error" },
            event: EventMeta {
                kind: "event",
                category: "agent",
                action: "run_error",
                outcome: "failure",
                duration_ms: None,
            },
            trace,
            error: Some(ErrorMeta { code, message: msg }),
            details: None,
            message: "agent run error",
        });
    }

    pub fn log_agent_event(
        &self,
        trace: TraceMeta<'_>,
        action: &str,
        outcome: &str,
        details: &Value,
        message: &str,
    ) {
        self.record_trace(trace, action, details);
        self.record_log(&StructuredLog {
            timestamp: now_rfc3339_ms(),
            log: LogMeta { level: "info" },
            event: EventMeta {
                kind: "event",
                category: "agent",
                action,
                outcome,
                duration_ms: None,
            },
            trace,
            error: None,
            details: Some(redact_json(details)),
            message,
        });
    }

    fn append_line(&self, path: &Path, line: &str) {
        let Ok(_guard) = self.write_lock.lock() else {
            return;
        };
        if let Some(parent) = path.parent()
            && !parent.as_os_str().is_empty()
        {
            let _ = std::fs::create_dir_all(parent);
        }
        if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(path) {
            let _ = writeln!(file, "{line}");
        }
    }
}
