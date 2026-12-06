use std::path::Path;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::llm::{Message, Role};

const MAX_VISION_IMAGE_BYTES: usize = 10 * 1024 * 1024;

/// 模型多模态（识图）能力判定结果
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum VisionSupport {
    /// 明确支持图像输入（如 GPT-4o / Claude 3+ / Gemini / Qwen-VL / GLM-4V）
    Supported,
    /// 明确为纯文本模型（如 DeepSeek-Chat/Reasoner / Qwen-Coder / o1-mini），不发送 `image_url`
    Unsupported,
    /// 未知或聚合路由模型（如 `auto/*`）：按需尝试发图，若接口拒收则自动降级为纯文本重试
    Auto,
}

impl VisionSupport {
    #[must_use]
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Supported => "supported",
            Self::Unsupported => "unsupported",
            Self::Auto => "auto",
        }
    }
}

/// 解析可选的环境变量覆盖（`OPENAI_SUPPORTS_VISION=true|false|auto`）
#[must_use]
pub fn parse_vision_override(raw: Option<&str>) -> Option<VisionSupport> {
    let val = raw?.trim().to_ascii_lowercase();
    match val.as_str() {
        "1" | "true" | "yes" | "supported" => Some(VisionSupport::Supported),
        "0" | "false" | "no" | "unsupported" => Some(VisionSupport::Unsupported),
        "auto" => Some(VisionSupport::Auto),
        _ => None,
    }
}

const VISION_PATTERNS: &[&str] = &[
    "gpt-4o",
    "gpt-4.1",
    "gpt-4-turbo",
    "gpt-4-vision",
    "gpt-5",
    "chatgpt-4o",
    "o1",
    "o3",
    "o4",
    "claude-3",
    "claude-4",
    "claude-sonnet",
    "claude-opus",
    "claude-haiku",
    "gemini-",
    "qwen-vl",
    "qwen2-vl",
    "qwen2.5-vl",
    "qwen3-vl",
    "qvq",
    "glm-4v",
    "glm-4.5v",
    "glm-4.6v",
    "doubao-vision",
    "doubao-1.5-vision",
    "kimi-k2.5",
    "moonshot-v1-vision",
    "pixtral",
    "llava",
    "minicpm-v",
    "internvl",
    "step-1v",
    "yi-vision",
    "vision",
    "-vl",
];

const TEXT_ONLY_PATTERNS: &[&str] = &[
    "deepseek-chat",
    "deepseek-reasoner",
    "deepseek-v3",
    "deepseek-r1",
    "deepseek-coder",
    "o1-mini",
    "o1-preview",
    "o3-mini",
    "gpt-3.5",
    "qwen-coder",
    "qwen2.5-coder",
    "qwen3-coder",
    "codestral",
    "starcoder",
    "llama-3.1",
    "llama-3.3",
    "mistral-small",
    "mistral-large",
    "moonshot-v1-8k",
    "moonshot-v1-32k",
    "moonshot-v1-128k",
];

const VISION_REJECTION_INDICATORS: &[&str] = &[
    "image_url",
    "multimodal",
    "vision",
    "does not support image",
    "doesn't support image",
    "not support image",
    "unknown variant `image_url`",
    "expected a string",
    "content must be a string",
    "invalid content type",
    "image input",
    "unsupported media",
];

/// 根据模型名称启发式推断多模态支持情况
#[must_use]
pub fn infer_vision_support(model: &str) -> VisionSupport {
    let m = model.trim().to_ascii_lowercase();
    if m.is_empty() {
        return VisionSupport::Auto;
    }

    if TEXT_ONLY_PATTERNS.iter().any(|p| m.contains(p)) {
        return VisionSupport::Unsupported;
    }
    if VISION_PATTERNS.iter().any(|p| m.contains(p)) {
        return VisionSupport::Supported;
    }
    VisionSupport::Auto
}

/// 判断 HTTP 错误响应是否因为模型不支持多模态 `image_url` 输入
#[must_use]
pub fn is_vision_rejection_error(status_code: u16, body: &str) -> bool {
    if !matches!(status_code, 400 | 404 | 415 | 422) {
        return false;
    }
    let lower = body.to_ascii_lowercase();
    VISION_REJECTION_INDICATORS
        .iter()
        .any(|needle| lower.contains(needle))
}

fn encode_base64(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b0 = u32::from(chunk[0]);
        let b1 = u32::from(*chunk.get(1).unwrap_or(&0));
        let b2 = u32::from(*chunk.get(2).unwrap_or(&0));
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((triple >> 18) & 0x3F) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3F) as usize] as char);
        out.push(if chunk.len() > 1 {
            TABLE[((triple >> 6) & 0x3F) as usize] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            TABLE[(triple & 0x3F) as usize] as char
        } else {
            '='
        });
    }
    out
}

pub fn encode_image_data_url(path_str: &str) -> Option<String> {
    let path = Path::new(path_str);
    let mime = match path.extension().and_then(|e| e.to_str()) {
        Some(e) if e.eq_ignore_ascii_case("png") => "image/png",
        Some(e) if e.eq_ignore_ascii_case("jpg") || e.eq_ignore_ascii_case("jpeg") => "image/jpeg",
        Some(e) if e.eq_ignore_ascii_case("webp") => "image/webp",
        _ => return None,
    };
    let bytes = std::fs::read(path).ok()?;
    if bytes.is_empty() || bytes.len() > MAX_VISION_IMAGE_BYTES {
        return None;
    }
    Some(format!("data:{mime};base64,{}", encode_base64(&bytes)))
}

/// 序列化用户消息内容：支持识图时编码 `image_url`；不支持识图时自动降级为纯文本并告知模型
#[must_use]
pub fn serialize_user_content(msg: &Message, allow_vision: bool, model: &str) -> Value {
    if msg.image_paths.is_empty() {
        return Value::String(msg.content.clone());
    }

    if !allow_vision {
        let names = msg
            .image_paths
            .iter()
            .map(|p| {
                Path::new(p)
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or(p.as_str())
            })
            .collect::<Vec<_>>()
            .join("、");
        let notice = format!(
            "{}\n\n[系统提示：用户附带了图片（{names}），但当前配置的模型 `{model}` 不支持直接读取图片内容。\
             请如实告知用户当前模型不支持多模态识图，并建议：① 在设置中切换支持视觉的模型（如 GPT-4o / Claude / Gemini / Qwen-VL），\
             ② 上传 PDF 或 OFD 电子发票原件，或 ③ 直接补充票面金额、日期与商户信息由你登记。切勿编造图片内容。]",
            msg.content
        );
        return Value::String(notice);
    }

    let mut parts = vec![json!({ "type": "text", "text": msg.content })];
    for path in &msg.image_paths {
        if let Some(url) = encode_image_data_url(path) {
            parts.push(json!({
                "type": "image_url",
                "image_url": { "url": url }
            }));
        }
    }
    if parts.len() > 1 {
        Value::Array(parts)
    } else {
        Value::String(msg.content.clone())
    }
}

/// 将内部 `Message` 序列化为 `OpenAI` Chat Completions 兼容 JSON（含多模态降级与 `tool_calls`）
#[must_use]
pub fn serialize_openai_message(msg: &Message, allow_vision: bool, model: &str) -> Value {
    let role = match msg.role {
        Role::System => "system",
        Role::User => "user",
        Role::Assistant => "assistant",
        Role::Tool => "tool",
    };

    let content = if msg.role == Role::User {
        serialize_user_content(msg, allow_vision, model)
    } else {
        Value::String(msg.content.clone())
    };

    let mut obj = json!({
        "role": role,
        "content": content,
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
