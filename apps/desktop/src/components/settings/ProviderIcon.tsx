import ai302Icon from "@lobehub/icons-static-svg/icons/ai302-color.svg";
import aihubmixIcon from "@lobehub/icons-static-svg/icons/aihubmix-color.svg";
import baiduIcon from "@lobehub/icons-static-svg/icons/baiducloud-color.svg";
import claudeIcon from "@lobehub/icons-static-svg/icons/claude-color.svg";
import deepseekIcon from "@lobehub/icons-static-svg/icons/deepseek-color.svg";
import fireworksIcon from "@lobehub/icons-static-svg/icons/fireworks-color.svg";
import geminiIcon from "@lobehub/icons-static-svg/icons/gemini-color.svg";
import grokIcon from "@lobehub/icons-static-svg/icons/grok.svg";
import groqIcon from "@lobehub/icons-static-svg/icons/groq.svg";
import hunyuanIcon from "@lobehub/icons-static-svg/icons/hunyuan-color.svg";
import kimiIcon from "@lobehub/icons-static-svg/icons/kimi-color.svg";
import lmstudioIcon from "@lobehub/icons-static-svg/icons/lmstudio.svg";
import minimaxIcon from "@lobehub/icons-static-svg/icons/minimax-color.svg";
import mistralIcon from "@lobehub/icons-static-svg/icons/mistral-color.svg";
import modelscopeIcon from "@lobehub/icons-static-svg/icons/modelscope-color.svg";
import nvidiaIcon from "@lobehub/icons-static-svg/icons/nvidia-color.svg";
import ollamaIcon from "@lobehub/icons-static-svg/icons/ollama.svg";
import openaiIcon from "@lobehub/icons-static-svg/icons/openai.svg";
import openrouterIcon from "@lobehub/icons-static-svg/icons/openrouter.svg";
import qwenIcon from "@lobehub/icons-static-svg/icons/qwen-color.svg";
import siliconflowIcon from "@lobehub/icons-static-svg/icons/siliconcloud-color.svg";
import stepfunIcon from "@lobehub/icons-static-svg/icons/stepfun-color.svg";
import togetherIcon from "@lobehub/icons-static-svg/icons/together-color.svg";
import volcengineIcon from "@lobehub/icons-static-svg/icons/volcengine-color.svg";
import zhipuIcon from "@lobehub/icons-static-svg/icons/zhipu-color.svg";
import { Globe, Sparkles, Terminal } from "lucide-react";
import { useThemeStore } from "../../lib/theme";

interface IconEntry {
  src: string;
  monochrome?: boolean;
}

const PROVIDER_ICONS: Record<string, IconEntry> = {
  deepseek: { src: deepseekIcon },
  qwen: { src: qwenIcon },
  zhipu: { src: zhipuIcon },
  moonshot: { src: kimiIcon },
  volcengine: { src: volcengineIcon },
  minimax: { src: minimaxIcon },
  stepfun: { src: stepfunIcon },
  baidu: { src: baiduIcon },
  tencent: { src: hunyuanIcon },
  openai: { src: openaiIcon, monochrome: true },
  anthropic: { src: claudeIcon },
  google: { src: geminiIcon },
  xai: { src: grokIcon, monochrome: true },
  mistral: { src: mistralIcon },
  groq: { src: groqIcon, monochrome: true },
  openrouter: { src: openrouterIcon, monochrome: true },
  siliconflow: { src: siliconflowIcon },
  together: { src: togetherIcon },
  fireworks: { src: fireworksIcon },
  nvidia: { src: nvidiaIcon },
  modelscope: { src: modelscopeIcon },
  aihubmix: { src: aihubmixIcon },
  "302ai": { src: ai302Icon },
  ollama: { src: ollamaIcon, monochrome: true },
  lmstudio: { src: lmstudioIcon, monochrome: true },
  "lm-studio": { src: lmstudioIcon, monochrome: true },
};

interface ProviderIconProps {
  id: string;
  size?: "sm" | "md";
}

export function ProviderIcon({ id, size = "md" }: ProviderIconProps) {
  const colorMode = useThemeStore((s) => s.colorMode);
  const isDark =
    colorMode === "dark" ||
    (colorMode === "system" &&
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);
  const normalized = id.trim().toLowerCase();
  const dim = size === "sm" ? "h-3.5 w-3.5" : "h-4 w-4";
  const entry = PROVIDER_ICONS[normalized];

  if (entry) {
    return (
      <img
        src={entry.src}
        alt=""
        className={`shrink-0 object-contain ${dim} ${entry.monochrome && isDark ? "invert" : ""}`}
      />
    );
  }

  if (normalized.includes("magpie")) {
    return <Sparkles className={`shrink-0 text-accent ${dim}`} />;
  }
  if (normalized.includes("llama")) {
    return <Terminal className={`shrink-0 text-secondary ${dim}`} />;
  }
  return <Globe className={`shrink-0 text-secondary ${dim}`} />;
}
