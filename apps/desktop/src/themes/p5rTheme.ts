import { defineTheme } from "@astryxdesign/core/theme";
import { appleClassicTheme } from "./appleClassicTheme";

export const p5rTheme = defineTheme({
  name: "p5r-royal",
  extends: appleClassicTheme,
  tokens: {
    "--radius-inner": "0px",
    "--radius-element": "2px",
    "--radius-container": "2px",
    "--radius-page": "4px",
    "--radius-chat": "4px",
    "--font-weight-semibold": "700",
    "--font-weight-bold": "800",

    "--shadow-low": "2px 2px 0px light-dark(#0d0d0d, #e60012)",
    "--shadow-med": "4px 4px 0px light-dark(#0d0d0d, #e60012)",
    "--shadow-high": "6px 6px 0px light-dark(#0d0d0d, #e60012)",
    "--shadow-inset-hover": "inset 0px 0px 0px 2px #e6001280",
    "--shadow-inset-selected": "inset 0px 0px 0px 2px #e60012",

    "--color-background-body": ["#f2d8db", "#08080a"],
    "--color-background-surface": ["#ffffff", "#111116"],
    "--color-background-card": ["#ffffff", "#14141a"],
    "--color-background-popover": ["#ffffff", "#1b1b22"],
    "--color-background-muted": ["#14141812", "#261418"],
    "--color-background-inverted": ["#0d0d0d", "#ffffff"],

    "--color-text-primary": ["#0d0d0d", "#ffffff"],
    "--color-text-secondary": ["#3d2428", "#d4c8ca"],
    "--color-icon-primary": ["#0d0d0d", "#ffffff"],
    "--color-icon-secondary": ["#3d2428", "#d4c8ca"],

    "--color-accent": ["#e60012", "#ff1a2b"],
    "--color-accent-muted": ["#e6001222", "#e6001238"],
    "--color-text-accent": ["#d90011", "#ff2e3d"],
    "--color-icon-accent": ["#e60012", "#ff2e3d"],
    "--color-on-accent": "#ffffff",

    "--color-border": ["#0d0d0dd9", "#e6001273"],
    "--color-border-emphasized": ["#0d0d0d", "#ff1a2b"],
    "--color-border-control": ["#0d0d0d99", "#ffffff4d"],

    "--color-info": ["#e60012", "#ff1a2b"],
    "--color-info-muted": ["#e600121f", "#e6001233"],
    "--color-on-info-muted": ["#0d0d0d", "#ff5c69"],
    "--color-text-info": ["#d90011", "#ff5c69"],

    "--color-warning": ["#d97706", "#ffe600"],
    "--color-warning-muted": ["#ffe60040", "#ffe60026"],
    "--color-on-warning-muted": ["#0d0d0d", "#ffe600"],
    "--color-text-warning": ["#9a4400", "#ffe600"],

    "--color-error": ["#e60012", "#ff1a2b"],
    "--color-error-muted": ["#e6001222", "#ff1a2b33"],
    "--color-on-error-muted": ["#b3000e", "#ff6b78"],
    "--color-text-error": ["#d90011", "#ff6b78"],

    "--color-background-blue": ["#e600121a", "#e600122e"],
    "--color-border-blue": ["#e60012", "#ff1a2b"],
    "--color-text-blue": ["#d90011", "#ff5c69"],
    "--color-icon-blue": ["#e60012", "#ff2e3d"],

    "--color-background-yellow": ["#ffe60038", "#ffe60024"],
    "--color-border-yellow": ["#0d0d0d", "#ffe60080"],
    "--color-text-yellow": ["#0d0d0d", "#ffe600"],
    "--color-icon-yellow": ["#b45309", "#ffe600"],

    "--color-background-red": ["#e600121c", "#e6001233"],
    "--color-border-red": ["#e60012", "#ff1a2b"],
    "--color-text-red": ["#c80010", "#ff5c69"],
    "--color-icon-red": ["#e60012", "#ff2e3d"],
  },
});
