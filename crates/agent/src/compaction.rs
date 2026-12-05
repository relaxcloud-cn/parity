use std::collections::BTreeSet;
use std::fmt::Write as _;

use serde_json::Value;

use crate::error::AgentError;
use crate::llm::{LlmClient, Message, Role};

const CHECKPOINT_PREFIX: &str = "[COMPACTION_CHECKPOINT]";

const SUMMARIZATION_SYSTEM_PROMPT: &str = "\
You are a precise invoice-reconciliation context compactor. \
Summarize the conversation into a concise structured checkpoint so another LLM turn can continue seamlessly. \
NEVER invent or alter invoice numbers, tax IDs, or monetary amounts.";

const SUMMARIZATION_TEMPLATE: &str = "\
Use this EXACT format:

## Goal
[User's current reimbursement / reconciliation objective]

## Constraints & Preferences
- [Explicit rules or user steering instructions]

## Progress
### Done
- [x] [Completed steps and persisted ledger items]

### In Progress
- [ ] [Current unfinished work]

### Blocked
- [Issues waiting on user or missing files]

## Key Decisions
- [Classification or dedup decisions]

## Next Steps
1. [Immediate next action]

## Critical Context
- [Exact invoice numbers, file paths, artifact_ids, or error codes needed to continue]";

/// 上下文压缩配置（对标 `pi` 双阈值 + L1 零成本微压缩）
#[derive(Debug, Clone, Copy)]
pub struct CompactionConfig {
    pub enabled: bool,
    pub context_window_tokens: usize,
    pub reserve_tokens: usize,
    pub keep_recent_tokens: usize,
    pub micro_compact_keep_recent_tools: usize,
    pub micro_compact_min_bytes: usize,
}

impl Default for CompactionConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            context_window_tokens: 64_000,
            reserve_tokens: 12_000,
            keep_recent_tokens: 16_000,
            micro_compact_keep_recent_tools: 8,
            micro_compact_min_bytes: 3_000,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CompactionReport {
    pub micro_compacted_tools: usize,
    pub llm_compacted: bool,
    pub tokens_before: usize,
    pub tokens_after: usize,
    pub dropped_messages: usize,
}

/// 保守估算单条消息的 token 数（兼容中英文 + JSON `tool_calls`）
pub fn estimate_message_tokens(msg: &Message) -> usize {
    let mut chars = msg.content.chars().count();
    for tc in &msg.tool_calls {
        chars += tc.name.len() + tc.arguments.to_string().chars().count();
    }
    chars.div_ceil(3).max(4)
}

pub fn estimate_context_tokens(messages: &[Message]) -> usize {
    messages.iter().map(estimate_message_tokens).sum()
}

pub fn should_compact(tokens: usize, cfg: CompactionConfig) -> bool {
    cfg.enabled && tokens > cfg.context_window_tokens.saturating_sub(cfg.reserve_tokens)
}

/// 寻找合法的上下文切分点（对标 `pi/findCutPoint`）：
/// - 永远不切掉索引 0（System Prompt）
/// - 永远不在 `Role::Tool` 处切分，确保 `Assistant(tool_calls)` 与其所有 `Tool` 结果保持原子配对
pub fn find_cut_point(messages: &[Message], keep_recent_tokens: usize) -> Option<usize> {
    if messages.len() <= 2 {
        return None;
    }

    let valid_cuts: Vec<usize> = messages
        .iter()
        .enumerate()
        .skip(1)
        .filter(|(_, m)| matches!(m.role, Role::User | Role::Assistant))
        .map(|(idx, _)| idx)
        .collect();

    if valid_cuts.len() <= 1 {
        return None;
    }

    let mut accumulated = 0usize;
    let mut chosen = valid_cuts[0];
    for idx in (1..messages.len()).rev() {
        accumulated += estimate_message_tokens(&messages[idx]);
        if accumulated >= keep_recent_tokens {
            chosen = valid_cuts
                .iter()
                .copied()
                .find(|&c| c >= idx)
                .unwrap_or(*valid_cuts.last().unwrap_or(&1));
            break;
        }
    }

    if chosen <= 1 { None } else { Some(chosen) }
}

/// L1 零成本微压缩：绝不折叠最新一轮尚未被 LLM 阅读的 `Role::Tool` 结果，并保留最近 K 条完整工具输出
pub fn micro_compact_messages(messages: &mut [Message], cfg: CompactionConfig) -> usize {
    let last_assistant_idx = messages
        .iter()
        .rposition(|m| m.role == Role::Assistant)
        .unwrap_or(messages.len());

    let tool_indices: Vec<usize> = messages
        .iter()
        .enumerate()
        .filter(|(idx, m)| m.role == Role::Tool && *idx < last_assistant_idx)
        .map(|(idx, _)| idx)
        .collect();

    let protected_from = tool_indices
        .len()
        .saturating_sub(cfg.micro_compact_keep_recent_tools);
    let mut folded = 0usize;

    for &idx in &tool_indices[..protected_from] {
        let content = &messages[idx].content;
        if content.len() < cfg.micro_compact_min_bytes
            || content.starts_with("[micro-compacted:")
            || content.contains("approval_card_token")
        {
            continue;
        }
        let parsed: Option<Value> = serde_json::from_str(content).ok();
        let artifact_hint = parsed
            .as_ref()
            .and_then(|v| v.get("artifact_id"))
            .and_then(Value::as_str)
            .map(|id| format!(" artifact_id={id} (use read_artifact to recover)"))
            .unwrap_or_default();
        let tool_hint = parsed
            .as_ref()
            .and_then(|v| v.get("tool"))
            .and_then(Value::as_str)
            .unwrap_or("tool_result");
        messages[idx].content = format!(
            "[micro-compacted: {tool_hint}, original={} bytes.{artifact_hint}]",
            content.len()
        );
        folded += 1;
    }
    folded
}

/// 从被压缩区间中确定性提取关键业务事实（绝不依赖 LLM 记忆算账或记票号）
fn extract_deterministic_facts(slice: &[Message]) -> String {
    let mut artifacts = BTreeSet::new();
    let mut tools_used = BTreeSet::new();
    let mut invoice_ids = BTreeSet::new();

    for msg in slice {
        for tc in &msg.tool_calls {
            tools_used.insert(tc.name.clone());
        }
        if msg.role == Role::Tool
            && let Ok(val) = serde_json::from_str::<Value>(&msg.content)
        {
            if let Some(id) = val.get("artifact_id").and_then(Value::as_str) {
                artifacts.insert(id.to_string());
            }
            if let Some(id) = val.get("invoice_id").and_then(Value::as_str) {
                invoice_ids.insert(id.to_string());
            }
            if let Some(id) = val.get("invoice_number").and_then(Value::as_str) {
                invoice_ids.insert(id.to_string());
            }
        }
    }

    let mut lines = Vec::new();
    if !tools_used.is_empty() {
        let joined: Vec<&str> = tools_used.iter().map(String::as_str).collect();
        lines.push(format!("- Tools invoked: {}", joined.join(", ")));
    }
    if !invoice_ids.is_empty() {
        let joined: Vec<&str> = invoice_ids.iter().map(String::as_str).collect();
        lines.push(format!(
            "- Invoice IDs/Numbers touched (verify via ledger_query): {}",
            joined.join(", ")
        ));
    }
    if !artifacts.is_empty() {
        let joined: Vec<&str> = artifacts.iter().map(String::as_str).collect();
        lines.push(format!(
            "- Recoverable artifacts (use read_artifact): {}",
            joined.join(", ")
        ));
    }
    lines.join("\n")
}

fn serialize_for_summary(slice: &[Message]) -> String {
    let mut out = String::new();
    for msg in slice {
        let tag = match msg.role {
            Role::System => "SYSTEM",
            Role::User => "USER",
            Role::Assistant => "ASSISTANT",
            Role::Tool => "TOOL",
        };
        let _ = writeln!(out, "[{tag}]: {}", msg.content);
        for tc in &msg.tool_calls {
            let _ = writeln!(out, "[TOOL_CALL {}]: {}", tc.name, tc.arguments);
        }
    }
    out
}

fn build_compaction_prompt(dropped: &[Message]) -> String {
    let prev_summary = dropped
        .first()
        .filter(|m| m.content.starts_with(CHECKPOINT_PREFIX))
        .map(|m| m.content.as_str());
    let transcript = serialize_for_summary(dropped);
    if let Some(prev) = prev_summary {
        format!(
            "Update the existing checkpoint in <previous-summary> with the new messages.\n\
             <previous-summary>\n{prev}\n</previous-summary>\n\n\
             <new-messages>\n{transcript}\n</new-messages>\n\n{SUMMARIZATION_TEMPLATE}"
        )
    } else {
        format!("<conversation>\n{transcript}\n</conversation>\n\n{SUMMARIZATION_TEMPLATE}")
    }
}

/// 两级上下文压缩入口：先执行 L1 零成本微压缩，若仍超预算再执行 L2 增量结构化摘要
pub async fn compact_if_needed(
    messages: &mut Vec<Message>,
    llm: &dyn LlmClient,
    cfg: CompactionConfig,
) -> Result<CompactionReport, AgentError> {
    let tokens_before = estimate_context_tokens(messages);
    if !cfg.enabled {
        return Ok(CompactionReport {
            micro_compacted_tools: 0,
            llm_compacted: false,
            tokens_before,
            tokens_after: tokens_before,
            dropped_messages: 0,
        });
    }

    let micro_compacted_tools = micro_compact_messages(messages, cfg);
    let after_micro = estimate_context_tokens(messages);
    let cut_idx = if should_compact(after_micro, cfg) {
        find_cut_point(messages, cfg.keep_recent_tokens)
    } else {
        None
    };

    let Some(cut_idx) = cut_idx else {
        return Ok(CompactionReport {
            micro_compacted_tools,
            llm_compacted: false,
            tokens_before,
            tokens_after: after_micro,
            dropped_messages: 0,
        });
    };

    let dropped = &messages[1..cut_idx];
    let facts = extract_deterministic_facts(dropped);
    let summary_resp = llm
        .complete(
            &[
                Message::system(SUMMARIZATION_SYSTEM_PROMPT),
                Message::user(build_compaction_prompt(dropped)),
            ],
            &[],
        )
        .await?;

    let summary_text = summary_resp.content.unwrap_or_default().trim().to_string();
    if summary_text.is_empty() {
        return Ok(CompactionReport {
            micro_compacted_tools,
            llm_compacted: false,
            tokens_before,
            tokens_after: after_micro,
            dropped_messages: 0,
        });
    }

    let checkpoint_body = if facts.is_empty() {
        format!("{CHECKPOINT_PREFIX}\n{summary_text}")
    } else {
        format!(
            "{CHECKPOINT_PREFIX}\n{summary_text}\n\n## Deterministic Ledger/Artifact Facts\n{facts}"
        )
    };

    let dropped_count = cut_idx - 1;
    let mut next_messages = Vec::with_capacity(messages.len() - dropped_count + 1);
    next_messages.push(messages[0].clone());
    next_messages.push(Message::user(checkpoint_body));
    next_messages.extend_from_slice(&messages[cut_idx..]);
    *messages = next_messages;

    Ok(CompactionReport {
        micro_compacted_tools,
        llm_compacted: true,
        tokens_before,
        tokens_after: estimate_context_tokens(messages),
        dropped_messages: dropped_count,
    })
}
