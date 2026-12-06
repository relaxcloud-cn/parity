import { defineTheme } from "@astryxdesign/core/theme";
import { appleClassicTheme } from "./appleClassicTheme";

export const appleGraphiteTheme = defineTheme({
  name: "apple-graphite",
  extends: appleClassicTheme,
  tokens: {
    "--color-background-body": ["#f4f4f6", "#141416"],
    "--color-accent": ["#1d1d1f", "#e5e5ea"],
    "--color-accent-muted": ["#1d1d1f12", "#ffffff1f"],
    "--color-text-accent": ["#1d1d1f", "#f5f5f7"],
    "--color-icon-accent": ["#1d1d1f", "#f5f5f7"],
    "--color-on-accent": ["#ffffff", "#141416"],
    "--color-background-blue": ["#f4f4f6", "#ffffff14"],
    "--color-border-blue": ["#0000001a", "#ffffff26"],
    "--color-text-blue": ["#1d1d1f", "#f5f5f7"],
  },
});
