use std::collections::BTreeMap;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use async_trait::async_trait;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::error::AgentError;
use crate::llm::{LlmClient, LlmResponse, Message, Role, TokenUsage};
use crate::tool::{ToolCall, ToolSpec};
use crate::vision::{
    VisionSupport, infer_vision_support, is_vision_rejection_error, serialize_openai_message,
};

/// 兼容 `OpenAI` / `DeepSeek` / Gemini / Ollama 的统一 LLM 配置
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OpenAiConfig {
    pub api_base: String,
    pub api_key: String,
    pub model: String,
}

#[derive(Debug, Clone)]
pub struct OpenAiCompatibleLlm {
    cfg: OpenAiConfig,
    http: Client,
    vision_support: VisionSupport,
    vision_rejected: Arc<AtomicBool>,
}

#[derive(Debug, Deserialize)]
#[allow(clippy::struct_field_names)]
struct RawUsage {
    #[serde(default)]
    prompt_tokens: u64,
    #[serde(default)]
    completion_tokens: u64,
    #[serde(default)]
    total_tokens: u64,
}

impl From<RawUsage> for TokenUsage {
    fn from(raw: RawUsage) -> Self {
        let total = if raw.total_tokens > 0 {
            raw.total_tokens
        } else {
            raw.prompt_tokens.saturating_add(raw.completion_tokens)
        };
        Self {
            prompt_tokens: raw.prompt_tokens,
            completion_tokens: raw.completion_tokens,
            total_tokens: total,
            estimated: false,
        }
    }
}

#[derive(Debug, Deserialize)]
struct ChatCompletionResponse {
    choices: Vec<ChatChoice>,
    #[serde(default)]
    usage: Option<RawUsage>,
}

#[derive(Debug, Deserialize)]
struct ChatChoice {
    message: ChatMessageResp,
    #[serde(default)]
    finish_reason: Option<String>,
}

#[derive(Debug, Deserialize)]
struct ChatMessageResp {
    content: Option<String>,
    #[serde(default)]
    tool_calls: Vec<ChatToolCallResp>,
}

#[derive(Debug, Deserialize)]
struct ChatToolCallResp {
    id: String,
    function: ChatFunctionResp,
}

#[derive(Debug, Deserialize)]
struct ChatFunctionResp {
    name: String,
    arguments: String,
}

#[derive(Debug, Deserialize)]
struct StreamChunk {
    #[serde(default)]
    choices: Vec<StreamChoice>,
    #[serde(default)]
    usage: Option<RawUsage>,
}

#[derive(Debug, Deserialize)]
struct StreamChoice {
    #[serde(default)]
    delta: StreamDelta,
    #[serde(default)]
    finish_reason: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
struct StreamDelta {
    #[serde(default)]
    content: Option<String>,
    #[serde(default)]
    tool_calls: Vec<StreamToolCallDelta>,
}

#[derive(Debug, Deserialize)]
struct StreamToolCallDelta {
    #[serde(default)]
    index: usize,
    #[serde(default)]
    id: Option<String>,
    #[serde(default)]
    function: Option<StreamFunctionDelta>,
}

#[derive(Debug, Deserialize)]
struct StreamFunctionDelta {
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    arguments: Option<String>,
}

#[derive(Debug, Default)]
struct PartialToolCall {
    id: String,
    name: String,
    arguments: String,
}

#[derive(Debug, Default)]
struct StreamAccumulator {
    content: String,
    finish_reason: Option<String>,
    tool_calls: BTreeMap<usize, PartialToolCall>,
    usage: Option<TokenUsage>,
}

impl StreamAccumulator {
    fn apply_sse_line(&mut self, raw_line: &str, on_delta: &mut (dyn FnMut(&str) + Send)) {
        let line = raw_line.trim();
        let Some(data) = line.strip_prefix("data:") else {
            return;
        };
        let payload = data.trim();
        if payload.is_empty() || payload == "[DONE]" {
            return;
        }
        let Ok(chunk) = serde_json::from_str::<StreamChunk>(payload) else {
            return;
        };
        if let Some(u) = chunk.usage {
            self.usage = Some(u.into());
        }
        for choice in chunk.choices {
            if choice.finish_reason.is_some() {
                self.finish_reason = choice.finish_reason;
            }
            if let Some(text) = choice.delta.content
                && !text.is_empty()
            {
                self.content.push_str(&text);
                on_delta(&text);
            }
            for tc in choice.delta.tool_calls {
                let entry = self.tool_calls.entry(tc.index).or_default();
                if let Some(id) = tc.id {
                    entry.id.push_str(&id);
                }
                if let Some(func) = tc.function {
                    if let Some(name) = func.name {
                        entry.name.push_str(&name);
                    }
                    if let Some(args) = func.arguments {
                        entry.arguments.push_str(&args);
                    }
                }
            }
        }
    }

    fn finish(self, est_prompt_tokens: u64) -> Result<LlmResponse, AgentError> {
        if self.finish_reason.as_deref() == Some("length") && !self.tool_calls.is_empty() {
            return Err(AgentError::Llm(
                "llm response truncated by token limit; refusing to execute partial tool calls"
                    .to_string(),
            ));
        }
        let tool_calls: Vec<ToolCall> = self
            .tool_calls
            .into_values()
            .map(|tc| {
                let args: Value = serde_json::from_str(&tc.arguments)
                    .unwrap_or_else(|_| json!({ "raw": tc.arguments }));
                ToolCall {
                    id: tc.id,
                    name: tc.name,
                    arguments: args,
                }
            })
            .collect();
        let est_comp = estimate_tokens(&self.content).saturating_add(
            tool_calls
                .iter()
                .map(|t| estimate_tokens(&t.arguments.to_string()))
                .sum::<u64>(),
        );
        let usage = self.usage.unwrap_or(TokenUsage {
            prompt_tokens: est_prompt_tokens,
            completion_tokens: est_comp,
            total_tokens: est_prompt_tokens.saturating_add(est_comp),
            estimated: true,
        });
        Ok(LlmResponse {
            content: if self.content.is_empty() {
                None
            } else {
                Some(self.content)
            },
            tool_calls,
            usage: Some(usage),
        })
    }
}

fn estimate_tokens(text: &str) -> u64 {
    let chars = u64::try_from(text.chars().count()).unwrap_or(0);
    chars.div_ceil(3)
}

fn estimate_messages_tokens(messages: &[Message]) -> u64 {
    messages
        .iter()
        .map(|m| estimate_tokens(&m.content).saturating_add(4))
        .sum()
}

impl OpenAiCompatibleLlm {
    pub fn new(cfg: OpenAiConfig) -> Self {
        let vision_support = infer_vision_support(&cfg.model);
        let http = Client::builder()
            .timeout(Duration::from_secs(120))
            .build()
            .unwrap_or_else(|_| Client::new());
        Self {
            cfg,
            http,
            vision_support,
            vision_rejected: Arc::new(AtomicBool::new(false)),
        }
    }

    #[must_use]
    pub fn with_vision_support(mut self, support: VisionSupport) -> Self {
        self.vision_support = support;
        self
    }

    #[must_use]
    pub fn effective_vision_support(&self) -> VisionSupport {
        if self.vision_rejected.load(Ordering::Relaxed) {
            VisionSupport::Unsupported
        } else {
            self.vision_support
        }
    }

    fn allow_vision(&self) -> bool {
        self.effective_vision_support() != VisionSupport::Unsupported
    }

    fn build_request_body(
        &self,
        messages: &[Message],
        tools: &[ToolSpec],
        stream: bool,
        allow_vision: bool,
    ) -> Value {
        let mut obj = json!({
            "model": self.cfg.model,
            "messages": messages
                .iter()
                .map(|m| serialize_openai_message(m, allow_vision, &self.cfg.model))
                .collect::<Vec<_>>(),
            "tools": tools.iter().map(serialize_tool).collect::<Vec<_>>(),
            "stream": stream,
        });
        if stream {
            obj["stream_options"] = json!({ "include_usage": true });
        }
        obj
    }

    async fn send_with_vision_fallback(
        &self,
        messages: &[Message],
        tools: &[ToolSpec],
        stream: bool,
    ) -> Result<reqwest::Response, AgentError> {
        let url = format!(
            "{}/chat/completions",
            self.cfg.api_base.trim_end_matches('/')
        );
        let has_images = messages
            .iter()
            .any(|m| m.role == Role::User && !m.image_paths.is_empty());
        let allow_vision = self.allow_vision();
        let body = self.build_request_body(messages, tools, stream, allow_vision);
        let resp = self
            .http
            .post(&url)
            .bearer_auth(&self.cfg.api_key)
            .json(&body)
            .send()
            .await
            .map_err(|e| AgentError::Llm(e.to_string()))?;

        if resp.status().is_success() {
            return Ok(resp);
        }

        let status = resp.status();
        let text = resp.text().await.unwrap_or_default();
        if has_images && allow_vision && is_vision_rejection_error(status.as_u16(), &text) {
            self.vision_rejected.store(true, Ordering::Relaxed);
            let fallback_body = self.build_request_body(messages, tools, stream, false);
            let retry = self
                .http
                .post(&url)
                .bearer_auth(&self.cfg.api_key)
                .json(&fallback_body)
                .send()
                .await
                .map_err(|e| AgentError::Llm(e.to_string()))?;
            if retry.status().is_success() {
                return Ok(retry);
            }
            let r_status = retry.status();
            let r_text = retry.text().await.unwrap_or_default();
            return Err(AgentError::Llm(format!("http {r_status}: {r_text}")));
        }

        Err(AgentError::Llm(format!("http {status}: {text}")))
    }
}

fn serialize_tool(spec: &ToolSpec) -> Value {
    json!({
        "type": "function",
        "function": {
            "name": spec.name,
            "description": spec.description,
            "parameters": spec.parameters_schema,
        }
    })
}

#[async_trait]
impl LlmClient for OpenAiCompatibleLlm {
    async fn complete(
        &self,
        messages: &[Message],
        tools: &[ToolSpec],
    ) -> Result<LlmResponse, AgentError> {
        let resp = self
            .send_with_vision_fallback(messages, tools, false)
            .await?;

        let parsed: ChatCompletionResponse = resp
            .json()
            .await
            .map_err(|e| AgentError::Llm(e.to_string()))?;
        let choice = parsed
            .choices
            .into_iter()
            .next()
            .ok_or_else(|| AgentError::Llm("empty choices in llm response".to_string()))?;

        if choice.finish_reason.as_deref() == Some("length")
            && !choice.message.tool_calls.is_empty()
        {
            return Err(AgentError::Llm(
                "llm response truncated by token limit; refusing to execute partial tool calls"
                    .to_string(),
            ));
        }

        let tool_calls = choice
            .message
            .tool_calls
            .into_iter()
            .map(|tc| {
                let args: Value = serde_json::from_str(&tc.function.arguments)
                    .unwrap_or_else(|_| json!({ "raw": tc.function.arguments }));
                ToolCall {
                    id: tc.id,
                    name: tc.function.name,
                    arguments: args,
                }
            })
            .collect();

        let est_prompt = estimate_messages_tokens(messages);
        let est_comp = choice.message.content.as_deref().map_or(0, estimate_tokens);
        let usage = parsed.usage.map_or(
            TokenUsage {
                prompt_tokens: est_prompt,
                completion_tokens: est_comp,
                total_tokens: est_prompt.saturating_add(est_comp),
                estimated: true,
            },
            TokenUsage::from,
        );

        Ok(LlmResponse {
            content: choice.message.content,
            tool_calls,
            usage: Some(usage),
        })
    }

    async fn complete_stream(
        &self,
        messages: &[Message],
        tools: &[ToolSpec],
        on_delta: &mut (dyn for<'a> FnMut(&'a str) + Send),
    ) -> Result<LlmResponse, AgentError> {
        let mut resp = self
            .send_with_vision_fallback(messages, tools, true)
            .await?;

        let mut acc = StreamAccumulator::default();
        let mut buf = String::new();
        while let Some(bytes) = resp
            .chunk()
            .await
            .map_err(|e| AgentError::Llm(e.to_string()))?
        {
            buf.push_str(&String::from_utf8_lossy(&bytes));
            while let Some(pos) = buf.find('\n') {
                let line = buf[..pos].to_string();
                buf.drain(..=pos);
                acc.apply_sse_line(&line, on_delta);
            }
        }
        if !buf.trim().is_empty() {
            acc.apply_sse_line(&buf, on_delta);
        }
        acc.finish(estimate_messages_tokens(messages))
    }
}
