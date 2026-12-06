import type { DefinedTheme } from "@astryxdesign/core/theme";
import { create } from "zustand";
import {
  appleClassicTheme,
  appleGraphiteTheme,
  appleSageTheme,
  appleWarmTheme,
  p5rRoyalTheme,
} from "../themes/apple-family";

export type ThemeId = "classic" | "graphite" | "warm" | "sage" | "p5r";
export type ColorMode = "light" | "dark" | "system";

export interface ThemePreset {
  id: ThemeId;
  name: string;
  tagline: string;
  theme: DefinedTheme;
  swatches: [string, string, string];
}

const THEME_STORAGE_KEY = "invoice_agent_apple_theme";
const MODE_STORAGE_KEY = "invoice_agent_apple_mode";

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: "classic",
    name: "晴空经典",
    tagline: "通透克制，日常首选",
    theme: appleClassicTheme,
    swatches: ["#f5f5f7", "#ffffff", "#0071e3"],
  },
  {
    id: "graphite",
    name: "沉稳石墨",
    tagline: "低饱和极简，专注沉浸",
    theme: appleGraphiteTheme,
    swatches: ["#f4f4f6", "#ffffff", "#1d1d1f"],
  },
  {
    id: "warm",
    name: "温润暖纸",
    tagline: "柔和米白，久看舒适",
    theme: appleWarmTheme,
    swatches: ["#f6f4ef", "#fffefb", "#2c2a26"],
  },
  {
    id: "sage",
    name: "青瓷松绿",
    tagline: "清雅宁静，轻松对账",
    theme: appleSageTheme,
    swatches: ["#f2f6f4", "#ffffff", "#0f766e"],
  },
  {
    id: "p5r",
    name: "怪盗红黑 · P5R",
    tagline: "绯红暗墨与皇家金，高反差舞台感",
    theme: p5rRoyalTheme,
    swatches: ["#e60012", "#0d0d0d", "#ffe600"],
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
  return "classic";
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
      id: "classic",
      name: "晴空经典",
      tagline: "通透克制，日常首选",
      theme: appleClassicTheme,
      swatches: ["#f5f5f7", "#ffffff", "#0071e3"],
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
