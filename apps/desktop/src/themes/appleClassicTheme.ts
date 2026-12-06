import { defineTheme } from "@astryxdesign/core/theme";
import { neutralTheme } from "@astryxdesign/theme-neutral/built";

export const appleClassicTheme = defineTheme({
  name: "apple-classic",
  extends: neutralTheme,
  typography: {
    scale: { base: 13, ratio: 1.14 },
    body: {
      family: "-apple-system",
      fallbacks:
        'BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "PingFang SC", "Hiragino Sans GB", "Helvetica Neue", sans-serif',
    },
    heading: {
      family: "-apple-system",
      fallbacks:
        'BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "PingFang SC", "Hiragino Sans GB", "Helvetica Neue", sans-serif',
    },
    code: {
      family: "SF Mono",
      fallbacks: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
    },
  },
  components: {
    icon: {
      "size:xsm": { width: "12px", height: "12px" },
      "size:sm": { width: "14px", height: "14px" },
      "size:md": { width: "16px", height: "16px" },
      "size:lg": { width: "18px", height: "18px" },
    },
    badge: {
      "variant:success": {
        backgroundColor: "var(--color-success-muted)",
        color: "var(--color-on-success-muted)",
        boxShadow: "inset 0 0 0 1px var(--color-border-green)",
      },
      "variant:warning": {
        backgroundColor: "var(--color-warning-muted)",
        color: "var(--color-on-warning-muted)",
        boxShadow: "inset 0 0 0 1px var(--color-border-yellow)",
      },
      "variant:info": {
        backgroundColor: "var(--color-info-muted)",
        color: "var(--color-on-info-muted)",
        boxShadow: "inset 0 0 0 1px var(--color-border-blue)",
      },
      "variant:error": {
        backgroundColor: "var(--color-error-muted)",
        color: "var(--color-on-error-muted)",
        boxShadow: "inset 0 0 0 1px var(--color-border-red)",
      },
    },
  },
  tokens: {
    "--radius-none": "0px",
    "--radius-inner": "6px",
    "--radius-element": "8px",
    "--radius-container": "12px",
    "--radius-page": "14px",
    "--radius-chat": "18px",
    "--radius-full": "9999px",
    "--font-size-4xs": "0.5625rem",
    "--font-size-3xs": "0.625rem",
    "--font-size-2xs": "0.65625rem",
    "--font-size-xs": "0.6875rem",
    "--font-size-sm": "0.75rem",
    "--font-size-base": "0.8125rem",
    "--font-size-lg": "0.9375rem",
    "--font-size-xl": "1.125rem",
    "--font-size-2xl": "1.3125rem",
    "--font-size-3xl": "1.5rem",
    "--text-body-size": "0.8125rem",
    "--text-body-leading": "1.5",
    "--text-label-size": "0.75rem",
    "--text-label-leading": "1.35",
    "--text-supporting-size": "0.6875rem",
    "--text-supporting-leading": "1.4",
    "--font-weight-semibold": "580",
    "--font-weight-bold": "600",

    "--color-background-body": ["#f5f5f7", "#141416"],
    "--color-background-surface": ["#ffffff", "#1c1c1e"],
    "--color-background-card": ["#ffffff", "#1c1c1e"],
    "--color-background-popover": ["#ffffff", "#242426"],
    "--color-background-muted": ["#f2f2f7", "#2c2c2e"],
    "--color-background-inverted": ["#1d1d1f", "#f5f5f7"],

    "--color-text-primary": ["#1d1d1f", "#f5f5f7"],
    "--color-text-secondary": ["#6e6e73", "#98989d"],
    "--color-text-disabled": ["#aeaeb2", "#636366"],
    "--color-icon-primary": ["#1d1d1f", "#f5f5f7"],
    "--color-icon-secondary": ["#6e6e73", "#98989d"],
    "--color-icon-disabled": ["#aeaeb2", "#636366"],

    "--color-accent": ["#0071e3", "#0a84ff"],
    "--color-accent-muted": ["#0071e314", "#0a84ff26"],
    "--color-text-accent": ["#0071e3", "#409cff"],
    "--color-icon-accent": ["#0071e3", "#409cff"],
    "--color-on-accent": "#ffffff",

    "--color-neutral": ["#0000000a", "#ffffff14"],
    "--color-overlay": ["#0000004d", "#00000099"],
    "--color-overlay-hover": ["#00000008", "#ffffff0f"],
    "--color-overlay-pressed": ["#00000012", "#ffffff1a"],

    "--color-border": ["#00000012", "#ffffff17"],
    "--color-border-emphasized": ["#0000001f", "#ffffff26"],
    "--color-border-control": ["#0000001f", "#ffffff29"],

    "--color-info": ["#0071e3", "#0a84ff"],
    "--color-info-muted": ["#eff6ff", "#0a84ff24"],
    "--color-on-info": "#ffffff",
    "--color-on-info-muted": ["#005bb5", "#64b5ff"],
    "--color-text-info": ["#0071e3", "#64b5ff"],

    "--color-success": ["#248a3d", "#30d158"],
    "--color-success-muted": ["#edf9f0", "#30d15824"],
    "--color-on-success": "#ffffff",
    "--color-on-success-muted": ["#1d7a34", "#63e683"],
    "--color-text-success": ["#248a3d", "#63e683"],

    "--color-warning": ["#b25000", "#ff9f0a"],
    "--color-warning-muted": ["#fff8eb", "#ff9f0a24"],
    "--color-on-warning": "#ffffff",
    "--color-on-warning-muted": ["#9a4400", "#ffb84d"],
    "--color-text-warning": ["#b25000", "#ffb84d"],

    "--color-error": ["#d70015", "#ff453a"],
    "--color-error-muted": ["#fff2f2", "#ff453a24"],
    "--color-on-error": "#ffffff",
    "--color-on-error-muted": ["#b42318", "#ff7a72"],
    "--color-text-error": ["#d70015", "#ff7a72"],

    "--color-background-blue": ["#f2f7ff", "#0a84ff1f"],
    "--color-border-blue": ["#0071e32e", "#0a84ff47"],
    "--color-text-blue": ["#005bb5", "#64b5ff"],
    "--color-icon-blue": ["#0071e3", "#64b5ff"],

    "--color-background-green": ["#f2fbf4", "#30d1581c"],
    "--color-border-green": ["#248a3d2b", "#30d15840"],
    "--color-text-green": ["#1d7a34", "#63e683"],
    "--color-icon-green": ["#248a3d", "#63e683"],

    "--color-background-yellow": ["#fffaf0", "#ff9f0a1c"],
    "--color-border-yellow": ["#b250002e", "#ff9f0a42"],
    "--color-text-yellow": ["#9a4400", "#ffb84d"],
    "--color-icon-yellow": ["#b25000", "#ffb84d"],

    "--color-background-red": ["#fff5f5", "#ff453a1f"],
    "--color-border-red": ["#d700152b", "#ff453a42"],
    "--color-text-red": ["#b42318", "#ff7a72"],
    "--color-icon-red": ["#d70015", "#ff7a72"],

    "--color-background-purple": ["#f8f4ff", "#bf5af21f"],
    "--color-border-purple": ["#8944ab2e", "#bf5af242"],
    "--color-text-purple": ["#7d39a3", "#d68fff"],
    "--color-icon-purple": ["#8944ab", "#d68fff"],

    "--color-background-orange": ["#fff7ed", "#ff9f0a1c"],
    "--color-border-orange": ["#c2410c2b", "#ff9f0a40"],
    "--color-text-orange": ["#9a3412", "#ffb84d"],

    "--color-background-gray": ["#f2f2f7", "#2c2c2e"],
    "--color-border-gray": ["#00000012", "#ffffff17"],
    "--color-text-gray": ["#424245", "#d1d1d6"],
  },
});
