export type ProviderCategory = "cn" | "global" | "relay" | "local" | "custom";

export interface ProviderCategoryMeta {
  id: ProviderCategory;
  label: string;
}

export interface LlmProviderPreset {
  id: string;
  name: string;
  category: ProviderCategory;
  apiBase: string;
  defaultModel: string;
  suggestedModels: string[];
  keyPlaceholder: string;
  requiresKey: boolean;
}

export const PROVIDER_CATEGORIES: ProviderCategoryMeta[] = [
  { id: "cn", label: "国内厂商" },
  { id: "global", label: "国际主流" },
  { id: "relay", label: "聚合中转" },
  { id: "local", label: "本机服务" },
  { id: "custom", label: "自定义" },
];

export const CUSTOM_PROVIDER_PRESET: LlmProviderPreset = {
  id: "custom",
  name: "自定义 OpenAI 兼容",
  category: "custom",
  apiBase: "",
  defaultModel: "",
  suggestedModels: [],
  keyPlaceholder: "请输入 OpenAI 兼容服务的 API Key",
  requiresKey: true,
};

export const LLM_PROVIDER_PRESETS: LlmProviderPreset[] = [
  // 国内主流大模型厂商
  {
    id: "deepseek",
    name: "DeepSeek",
    category: "cn",
    apiBase: "https://api.deepseek.com/v1",
    defaultModel: "deepseek-chat",
    suggestedModels: ["deepseek-chat", "deepseek-reasoner"],
    keyPlaceholder: "sk-…（DeepSeek API Key）",
    requiresKey: true,
  },
  {
    id: "qwen",
    name: "通义千问",
    category: "cn",
    apiBase: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    defaultModel: "qwen-plus",
    suggestedModels: ["qwen-max", "qwen-plus", "qwen-turbo"],
    keyPlaceholder: "sk-…（阿里云百炼 API Key）",
    requiresKey: true,
  },
  {
    id: "zhipu",
    name: "智谱 GLM",
    category: "cn",
    apiBase: "https://open.bigmodel.cn/api/paas/v4",
    defaultModel: "glm-4-plus",
    suggestedModels: ["glm-4-plus", "glm-4-air", "glm-4-flash"],
    keyPlaceholder: "请输入智谱开放平台 API Key",
    requiresKey: true,
  },
  {
    id: "moonshot",
    name: "Kimi",
    category: "cn",
    apiBase: "https://api.moonshot.cn/v1",
    defaultModel: "kimi-k2-0711-preview",
    suggestedModels: ["kimi-k2-0711-preview", "moonshot-v1-32k"],
    keyPlaceholder: "sk-…（Moonshot API Key）",
    requiresKey: true,
  },
  {
    id: "volcengine",
    name: "火山方舟",
    category: "cn",
    apiBase: "https://ark.cn-beijing.volces.com/api/v3",
    defaultModel: "doubao-1-5-pro-32k-250115",
    suggestedModels: ["doubao-1-5-pro-32k-250115", "deepseek-v3-250324"],
    keyPlaceholder: "请输入火山方舟 API Key",
    requiresKey: true,
  },
  {
    id: "minimax",
    name: "MiniMax",
    category: "cn",
    apiBase: "https://api.minimaxi.com/v1",
    defaultModel: "MiniMax-Text-01",
    suggestedModels: ["MiniMax-Text-01", "abab6.5s-chat"],
    keyPlaceholder: "请输入 MiniMax API Key",
    requiresKey: true,
  },
  {
    id: "stepfun",
    name: "阶跃星辰",
    category: "cn",
    apiBase: "https://api.stepfun.com/v1",
    defaultModel: "step-2-mini",
    suggestedModels: ["step-2-16k", "step-2-mini"],
    keyPlaceholder: "请输入阶跃星辰 API Key",
    requiresKey: true,
  },
  {
    id: "baidu",
    name: "百度千帆",
    category: "cn",
    apiBase: "https://qianfan.baidubce.com/v2",
    defaultModel: "ernie-4.5-8k-preview",
    suggestedModels: ["ernie-4.5-8k-preview", "deepseek-v3"],
    keyPlaceholder: "bce-v3/…（千帆 API Key）",
    requiresKey: true,
  },
  {
    id: "tencent",
    name: "腾讯混元",
    category: "cn",
    apiBase: "https://api.hunyuan.cloud.tencent.com/v1",
    defaultModel: "hunyuan-turbo-latest",
    suggestedModels: ["hunyuan-turbo-latest", "hunyuan-lite"],
    keyPlaceholder: "sk-…（腾讯云混元 API Key）",
    requiresKey: true,
  },

  // 国际主流大模型厂商
  {
    id: "openai",
    name: "OpenAI",
    category: "global",
    apiBase: "https://api.openai.com/v1",
    defaultModel: "gpt-4o-mini",
    suggestedModels: ["gpt-4o", "gpt-4o-mini", "gpt-4.1", "o4-mini"],
    keyPlaceholder: "sk-…（OpenAI API Key）",
    requiresKey: true,
  },
  {
    id: "anthropic",
    name: "Anthropic",
    category: "global",
    apiBase: "https://api.anthropic.com/v1",
    defaultModel: "claude-sonnet-4-5",
    suggestedModels: ["claude-sonnet-4-5", "claude-haiku-4-5", "claude-opus-4-1"],
    keyPlaceholder: "sk-ant-…（Anthropic API Key）",
    requiresKey: true,
  },
  {
    id: "google",
    name: "Google Gemini",
    category: "global",
    apiBase: "https://generativelanguage.googleapis.com/v1beta/openai",
    defaultModel: "gemini-2.5-flash",
    suggestedModels: ["gemini-2.5-pro", "gemini-2.5-flash", "gemini-2.0-flash"],
    keyPlaceholder: "AIza…（Gemini API Key）",
    requiresKey: true,
  },
  {
    id: "xai",
    name: "xAI Grok",
    category: "global",
    apiBase: "https://api.x.ai/v1",
    defaultModel: "grok-3-mini",
    suggestedModels: ["grok-3", "grok-3-mini"],
    keyPlaceholder: "xai-…（xAI API Key）",
    requiresKey: true,
  },
  {
    id: "mistral",
    name: "Mistral",
    category: "global",
    apiBase: "https://api.mistral.ai/v1",
    defaultModel: "mistral-large-latest",
    suggestedModels: ["mistral-large-latest", "mistral-small-latest"],
    keyPlaceholder: "请输入 Mistral API Key",
    requiresKey: true,
  },
  {
    id: "groq",
    name: "Groq",
    category: "global",
    apiBase: "https://api.groq.com/openai/v1",
    defaultModel: "llama-3.3-70b-versatile",
    suggestedModels: ["llama-3.3-70b-versatile", "qwen-qwq-32b"],
    keyPlaceholder: "gsk_…（Groq API Key）",
    requiresKey: true,
  },

  // 聚合与中转平台
  {
    id: "openrouter",
    name: "OpenRouter",
    category: "relay",
    apiBase: "https://openrouter.ai/api/v1",
    defaultModel: "openai/gpt-4o-mini",
    suggestedModels: ["anthropic/claude-sonnet-4", "openai/gpt-4o-mini", "google/gemini-2.5-flash"],
    keyPlaceholder: "sk-or-…（OpenRouter API Key）",
    requiresKey: true,
  },
  {
    id: "siliconflow",
    name: "硅基流动",
    category: "relay",
    apiBase: "https://api.siliconflow.cn/v1",
    defaultModel: "deepseek-ai/DeepSeek-V3",
    suggestedModels: ["deepseek-ai/DeepSeek-V3", "Qwen/Qwen2.5-72B-Instruct"],
    keyPlaceholder: "sk-…（SiliconFlow API Key）",
    requiresKey: true,
  },
  {
    id: "together",
    name: "Together AI",
    category: "relay",
    apiBase: "https://api.together.xyz/v1",
    defaultModel: "meta-llama/Llama-3.3-70B-Instruct-Turbo",
    suggestedModels: ["meta-llama/Llama-3.3-70B-Instruct-Turbo", "deepseek-ai/DeepSeek-V3"],
    keyPlaceholder: "请输入 Together AI API Key",
    requiresKey: true,
  },
  {
    id: "fireworks",
    name: "Fireworks",
    category: "relay",
    apiBase: "https://api.fireworks.ai/inference/v1",
    defaultModel: "accounts/fireworks/models/deepseek-v3",
    suggestedModels: [
      "accounts/fireworks/models/deepseek-v3",
      "accounts/fireworks/models/llama-v3p3-70b-instruct",
    ],
    keyPlaceholder: "fw_…（Fireworks API Key）",
    requiresKey: true,
  },
  {
    id: "nvidia",
    name: "NVIDIA NIM",
    category: "relay",
    apiBase: "https://integrate.api.nvidia.com/v1",
    defaultModel: "meta/llama-3.3-70b-instruct",
    suggestedModels: ["meta/llama-3.3-70b-instruct", "deepseek-ai/deepseek-r1"],
    keyPlaceholder: "nvapi-…（NVIDIA NIM API Key）",
    requiresKey: true,
  },
  {
    id: "modelscope",
    name: "ModelScope 魔搭",
    category: "relay",
    apiBase: "https://api-inference.modelscope.cn/v1",
    defaultModel: "Qwen/Qwen2.5-72B-Instruct",
    suggestedModels: ["Qwen/Qwen2.5-72B-Instruct", "deepseek-ai/DeepSeek-V3"],
    keyPlaceholder: "请输入 ModelScope Access Token",
    requiresKey: true,
  },
  {
    id: "aihubmix",
    name: "AiHubMix",
    category: "relay",
    apiBase: "https://aihubmix.com/v1",
    defaultModel: "gpt-4o-mini",
    suggestedModels: ["gpt-4o-mini", "claude-sonnet-4-5"],
    keyPlaceholder: "sk-…（AiHubMix API Key）",
    requiresKey: true,
  },
  {
    id: "302ai",
    name: "302.AI",
    category: "relay",
    apiBase: "https://api.302.ai/v1",
    defaultModel: "gpt-4o-mini",
    suggestedModels: ["gpt-4o-mini", "deepseek-chat"],
    keyPlaceholder: "sk-…（302.AI API Key）",
    requiresKey: true,
  },

  // 本机模型服务
  {
    id: "magpie",
    name: "Magpie 网关",
    category: "local",
    apiBase: "http://127.0.0.1:3425/v1",
    defaultModel: "",
    suggestedModels: [],
    keyPlaceholder: "本机 Magpie 网关（通常无需手动填写）",
    requiresKey: false,
  },
  {
    id: "ollama",
    name: "Ollama",
    category: "local",
    apiBase: "http://127.0.0.1:11434/v1",
    defaultModel: "qwen2.5:14b",
    suggestedModels: ["qwen2.5:14b", "deepseek-r1:14b", "llama3.2"],
    keyPlaceholder: "Ollama 本机服务可留空（默认 ollama）",
    requiresKey: false,
  },
  {
    id: "lmstudio",
    name: "LM Studio",
    category: "local",
    apiBase: "http://127.0.0.1:1234/v1",
    defaultModel: "local-model",
    suggestedModels: [],
    keyPlaceholder: "LM Studio 本机服务可留空",
    requiresKey: false,
  },
  {
    id: "llamacpp",
    name: "llama.cpp",
    category: "local",
    apiBase: "http://127.0.0.1:8080/v1",
    defaultModel: "local-model",
    suggestedModels: [],
    keyPlaceholder: "llama.cpp server 本机服务可留空",
    requiresKey: false,
  },
];

function normBase(url: string): string {
  return url.trim().toLowerCase().replace(/\/+$/, "");
}

export function detectProviderPreset(apiBase: string): LlmProviderPreset {
  const target = normBase(apiBase);
  if (!target) return CUSTOM_PROVIDER_PRESET;
  const exact = LLM_PROVIDER_PRESETS.find((p) => normBase(p.apiBase) === target);
  if (exact) return exact;
  // Also match localhost alias for local services
  const localNormalized = target.replace("://localhost:", "://127.0.0.1:");
  const localMatch = LLM_PROVIDER_PRESETS.find((p) => normBase(p.apiBase) === localNormalized);
  return localMatch ?? CUSTOM_PROVIDER_PRESET;
}

export function getPresetsByCategory(category: ProviderCategory): LlmProviderPreset[] {
  if (category === "custom") return [CUSTOM_PROVIDER_PRESET];
  return LLM_PROVIDER_PRESETS.filter((p) => p.category === category);
}
