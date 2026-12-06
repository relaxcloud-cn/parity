import { defineTheme } from "@astryxdesign/core/theme";
import { appleClassicTheme } from "./appleClassicTheme";

export const p5rTheme = defineTheme({
  name: "p5r-royal",
  extends: appleClassicTheme,
  components: {
    button: {
      "variant:primary": {
        backgroundColor: "var(--color-accent)",
        color: "#ffffff",
        fontWeight: "700",
        letterSpacing: "0.02em",
        transform: "skewX(-6deg)",
        boxShadow: "3px 3px 0px light-dark(#111114, #ffffff2e)",
      },
      "variant:destructive": {
        backgroundColor: "#111114",
        color: "#f5c518",
        fontWeight: "700",
        transform: "skewX(-6deg)",
        boxShadow: "inset 0 0 0 1px #e60012, 3px 3px 0px #e60012",
      },
    },
    badge: {
      "variant:info": {
        backgroundColor: "var(--color-accent)",
        color: "#ffffff",
        fontWeight: "700",
        transform: "skewX(-6deg)",
      },
      "variant:warning": {
        backgroundColor: "var(--color-warning-muted)",
        color: "var(--color-on-warning-muted)",
        boxShadow: "inset 0 0 0 1px var(--color-border-yellow)",
      },
      "variant:error": {
        backgroundColor: "var(--color-error-muted)",
        color: "var(--color-on-error-muted)",
        boxShadow: "inset 0 0 0 1px var(--color-border-red)",
      },
      "variant:success": {
        backgroundColor: "var(--color-success-muted)",
        color: "var(--color-on-success-muted)",
        boxShadow: "inset 0 0 0 1px var(--color-border-green)",
      },
    },
  },
  tokens: {
    "--radius-inner": "2px",
    "--radius-element": "4px",
    "--radius-container": "6px",
    "--radius-page": "8px",
    "--radius-chat": "10px",
    "--font-weight-semibold": "600",
    "--font-weight-bold": "700",

    "--shadow-low": "0 2px 8px light-dark(rgba(17,17,20,0.06), rgba(0,0,0,0.45))",
    "--shadow-med": "0 6px 20px light-dark(rgba(17,17,20,0.10), rgba(0,0,0,0.60))",
    "--shadow-high": "0 14px 36px light-dark(rgba(17,17,20,0.14), rgba(0,0,0,0.75))",
    "--shadow-inset-hover": "inset 0px 0px 0px 1.5px #e6001266",
    "--shadow-inset-selected": "inset 0px 0px 0px 1.5px #e60012cc",

    "--color-background-body": ["#f4f2ef", "#09090c"],
    "--color-background-surface": ["#ffffff", "#111116"],
    "--color-background-card": ["#ffffff", "#15151b"],
    "--color-background-popover": ["#ffffff", "#1c1c24"],
    "--color-background-muted": ["#ece9e5", "#1e1e26"],
    "--color-background-inverted": ["#111114", "#f5f5f7"],

    "--color-text-primary": ["#111114", "#f4f4f6"],
    "--color-text-secondary": ["#5c5856", "#9a9aa6"],
    "--color-icon-primary": ["#111114", "#f4f4f6"],
    "--color-icon-secondary": ["#5c5856", "#9a9aa6"],

    "--color-accent": ["#d90429", "#e60012"],
    "--color-accent-muted": ["#d9042914", "#e6001222"],
    "--color-text-accent": ["#c80022", "#ff3b4a"],
    "--color-icon-accent": ["#d90429", "#ff3b4a"],
    "--color-on-accent": "#ffffff",

    "--color-border": ["#11111418", "#ffffff16"],
    "--color-border-emphasized": ["#11111430", "#ffffff2b"],
    "--color-border-control": ["#11111424", "#ffffff24"],

    "--color-info": ["#d90429", "#e60012"],
    "--color-info-muted": ["#d9042914", "#e6001224"],
    "--color-on-info-muted": ["#b3001e", "#ff6b78"],
    "--color-text-info": ["#c80022", "#ff6b78"],

    "--color-warning": ["#b45309", "#f5c518"],
    "--color-warning-muted": ["#fef7e0", "#f5c5181f"],
    "--color-on-warning-muted": ["#92400e", "#fcd34d"],
    "--color-text-warning": ["#b45309", "#fcd34d"],

    "--color-error": ["#d90429", "#ff3b4a"],
    "--color-error-muted": ["#fff0f2", "#ff3b4a22"],
    "--color-on-error-muted": ["#b3001e", "#ff7a85"],
    "--color-text-error": ["#c80022", "#ff7a85"],

    "--color-background-blue": ["#d9042912", "#e600121c"],
    "--color-border-blue": ["#d9042938", "#e6001252"],
    "--color-text-blue": ["#c80022", "#ff6b78"],
    "--color-icon-blue": ["#d90429", "#ff3b4a"],

    "--color-background-yellow": ["#fef7e0", "#f5c5181a"],
    "--color-border-yellow": ["#b4530933", "#f5c51847"],
    "--color-text-yellow": ["#92400e", "#fcd34d"],
    "--color-icon-yellow": ["#b45309", "#f5c518"],

    "--color-background-red": ["#fff0f2", "#e600121f"],
    "--color-border-red": ["#d9042933", "#e600124d"],
    "--color-text-red": ["#b3001e", "#ff7a85"],
    "--color-icon-red": ["#d90429", "#ff3b4a"],
  },
});
