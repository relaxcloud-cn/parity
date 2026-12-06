import type { DefinedTheme } from "@astryxdesign/core/theme";
import { butterTheme } from "@astryxdesign/theme-butter/built";
import { matchaTheme } from "@astryxdesign/theme-matcha/built";
import { neutralTheme } from "@astryxdesign/theme-neutral/built";
import { stoneTheme } from "@astryxdesign/theme-stone/built";
import { create } from "zustand";

export type ThemeId = "neutral" | "stone" | "matcha" | "butter";
export type ColorMode = "light" | "dark" | "system";

export interface ThemePreset {
  id: ThemeId;
  name: string;
  tagline: string;
  theme: DefinedTheme;
}

const THEME_STORAGE_KEY = "invoice_agent_astryx_theme";
const MODE_STORAGE_KEY = "invoice_agent_astryx_mode";

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: "neutral",
    name: "极简中性",
    tagline: "Astryx Neutral · 清晰高对比，适合高频票据核验",
    theme: neutralTheme,
  },
  {
    id: "stone",
    name: "温润暖石",
    tagline: "Astryx Stone · 柔和石质灰度，长时间审阅护眼",
    theme: stoneTheme,
  },
  {
    id: "matcha",
    name: "清雅抹茶",
    tagline: "Astryx Matcha · 低饱和松青调，沉静专注",
    theme: matchaTheme,
  },
  {
    id: "butter",
    name: "暖光奶油",
    tagline: "Astryx Butter · 温润纸感与靛蓝点缀",
    theme: butterTheme,
  },
];

export function isValidThemeId(val: unknown): val is ThemeId {
  return typeof val === "string" && THEME_PRESETS.some((t) => t.id === val);
}

export function isValidColorMode(val: unknown): val is ColorMode {
  return val === "light" || val === "dark" || val === "system";
}

export function getStoredTheme(): ThemeId {
  try {
    const param = new URLSearchParams(window.location.search).get("theme");
    if (isValidThemeId(param)) return param;
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (isValidThemeId(saved)) return saved;
  } catch {
    // ignore storage errors
  }
  return "neutral";
}

export function getStoredColorMode(): ColorMode {
  try {
    const param = new URLSearchParams(window.location.search).get("mode");
    if (isValidColorMode(param)) return param;
    const saved = window.localStorage.getItem(MODE_STORAGE_KEY);
    if (isValidColorMode(saved)) return saved;
  } catch {
    // ignore storage errors
  }
  return "light";
}

export function getThemePreset(id: ThemeId): ThemePreset {
  return (
    THEME_PRESETS.find((t) => t.id === id) ?? {
      id: "neutral",
      name: "极简中性",
      tagline: "Astryx Neutral · 清晰高对比，适合高频票据核验",
      theme: neutralTheme,
    }
  );
}

interface ThemeStoreState {
  themeId: ThemeId;
  colorMode: ColorMode;
  setThemeId: (id: ThemeId) => void;
  setColorMode: (mode: ColorMode) => void;
}

export const useThemeStore = create<ThemeStoreState>((set) => ({
  themeId: getStoredTheme(),
  colorMode: getStoredColorMode(),
  setThemeId: (themeId) => {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, themeId);
    } catch {
      // ignore storage errors
    }
    set({ themeId });
  },
  setColorMode: (colorMode) => {
    try {
      window.localStorage.setItem(MODE_STORAGE_KEY, colorMode);
    } catch {
      // ignore storage errors
    }
    set({ colorMode });
  },
}));
