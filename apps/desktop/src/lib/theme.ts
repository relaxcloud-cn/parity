import { create } from "zustand";

export type ThemeId = "classic" | "graphite" | "warm" | "sage";
export type ColorMode = "light" | "dark" | "system";

export interface ThemePreset {
  id: ThemeId;
  name: string;
  tagline: string;
  swatches: [string, string, string];
}

const THEME_STORAGE_KEY = "invoice_agent_apple_theme";
const MODE_STORAGE_KEY = "invoice_agent_apple_mode";

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: "classic",
    name: "Apple 经典蓝",
    tagline: "macOS 系统蓝与纯净冷灰 · 通透克制",
    swatches: ["#f5f5f7", "#ffffff", "#0071e3"],
  },
  {
    id: "graphite",
    name: "Apple 石墨极简",
    tagline: "macOS Graphite 沉稳石墨 · 极简专注",
    swatches: ["#f4f4f6", "#ffffff", "#1d1d1f"],
  },
  {
    id: "warm",
    name: "Apple 暖纸质感",
    tagline: "温润米白与深墨黑 · 柔和护眼",
    swatches: ["#f6f4ef", "#fffefb", "#2c2a26"],
  },
  {
    id: "sage",
    name: "Apple 青瓷护眼",
    tagline: "淡雾青灰与松石青绿 · 长时间对账舒适",
    swatches: ["#f2f6f4", "#ffffff", "#0f766e"],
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
      name: "Apple 经典蓝",
      tagline: "macOS 系统蓝与纯净冷灰 · 通透克制",
      swatches: ["#f5f5f7", "#ffffff", "#0071e3"],
    }
  );
}

export function syncApplePresetAttribute(id: ThemeId): void {
  document.documentElement.dataset.applePreset = id;
}

interface ThemeStoreState {
  themeId: ThemeId;
  colorMode: ColorMode;
  setThemeId: (id: ThemeId) => void;
  setColorMode: (mode: ColorMode) => void;
}

const initialTheme = getStoredTheme();
syncApplePresetAttribute(initialTheme);

export const useThemeStore = create<ThemeStoreState>((set) => ({
  themeId: initialTheme,
  colorMode: getStoredColorMode(),
  setThemeId: (themeId) => {
    syncApplePresetAttribute(themeId);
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
