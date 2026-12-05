use std::time::Duration;

use async_trait::async_trait;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::error::AgentError;
use crate::llm::{LlmClient, LlmResponse, Message, Role};
use crate::tool::{ToolCall, ToolSpec};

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
}

#[derive(Debug, Deserialize)]
struct ChatCompletionResponse {
    choices: Vec<ChatChoice>,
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

impl OpenAiCompatibleLlm {
    pub fn new(cfg: OpenAiConfig) -> Self {
        let http = Client::builder()
            .timeout(Duration::from_secs(90))
            .build()
            .unwrap_or_else(|_| Client::new());
        Self { cfg, http }
    }
}

fn serialize_message(msg: &Message) -> Value {
    let role = match msg.role {
        Role::System => "system",
        Role::User => "user",
        Role::Assistant => "assistant",
        Role::Tool => "tool",
    };

    let mut obj = json!({
        "role": role,
        "content": msg.content,
    });

    if let Some(id) = &msg.tool_call_id {
        obj["tool_call_id"] = Value::String(id.clone());
    }
    if !msg.tool_calls.is_empty() {
        let calls: Vec<Value> = msg
            .tool_calls
            .iter()
            .map(|tc| {
                json!({
                    "id": tc.id,
                    "type": "function",
                    "function": {
                        "name": tc.name,
                        "arguments": tc.arguments.to_string(),
                    }
                })
            })
            .collect();
        obj["tool_calls"] = Value::Array(calls);
    }
    obj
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
        let url = format!(
            "{}/chat/completions",
            self.cfg.api_base.trim_end_matches('/')
        );
        let body = json!({
            "model": self.cfg.model,
            "messages": messages.iter().map(serialize_message).collect::<Vec<_>>(),
            "tools": tools.iter().map(serialize_tool).collect::<Vec<_>>(),
        });

        let resp = self
            .http
            .post(url)
            .bearer_auth(&self.cfg.api_key)
            .json(&body)
            .send()
            .await
            .map_err(|e| AgentError::Llm(e.to_string()))?;

        if !resp.status().is_success() {
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            return Err(AgentError::Llm(format!("http {status}: {text}")));
        }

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

        let mut tool_calls = Vec::new();
        for tc in choice.message.tool_calls {
            let args: Value = serde_json::from_str(&tc.function.arguments)
                .unwrap_or_else(|_| json!({ "raw": tc.function.arguments }));
            tool_calls.push(ToolCall {
                id: tc.id,
                name: tc.function.name,
                arguments: args,
            });
        }

        Ok(LlmResponse {
            content: choice.message.content,
            tool_calls,
        })
    }
}
