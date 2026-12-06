import { defineTheme } from "@astryxdesign/core/theme";
import { appleClassicTheme } from "./appleClassicTheme";

export const appleSageTheme = defineTheme({
  name: "apple-sage",
  extends: appleClassicTheme,
  tokens: {
    "--color-background-body": ["#f2f6f4", "#131816"],
    "--color-background-surface": ["#ffffff", "#1a211e"],
    "--color-background-card": ["#ffffff", "#1a211e"],
    "--color-background-muted": ["#e9f0ec", "#232c28"],
    "--color-accent": ["#0f766e", "#2dd4bf"],
    "--color-accent-muted": ["#0f766e14", "#2dd4bf24"],
    "--color-text-accent": ["#0f766e", "#5eead4"],
    "--color-icon-accent": ["#0f766e", "#5eead4"],
    "--color-on-accent": ["#ffffff", "#0d1f1d"],
    "--color-background-blue": ["#eef7f5", "#2dd4bf1c"],
    "--color-border-blue": ["#0f766e2b", "#2dd4bf3d"],
    "--color-text-blue": ["#0f766e", "#5eead4"],
  },
});
