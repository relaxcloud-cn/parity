import { defineTheme } from "@astryxdesign/core/theme";
import { appleClassicTheme } from "./appleClassicTheme";

export const appleWarmTheme = defineTheme({
  name: "apple-warm",
  extends: appleClassicTheme,
  tokens: {
    "--color-background-body": ["#f6f4ef", "#181715"],
    "--color-background-surface": ["#fffefb", "#21201d"],
    "--color-background-card": ["#fffefb", "#21201d"],
    "--color-background-muted": ["#efece4", "#2c2a26"],
    "--color-accent": ["#2c2a26", "#e8e2d5"],
    "--color-accent-muted": ["#2c2a2612", "#e8e2d51f"],
    "--color-text-accent": ["#2c2a26", "#e8e2d5"],
    "--color-icon-accent": ["#2c2a26", "#e8e2d5"],
    "--color-on-accent": ["#ffffff", "#181715"],
    "--color-background-blue": ["#f5f2ea", "#e8e2d514"],
    "--color-border-blue": ["#2c2a261f", "#e8e2d529"],
    "--color-text-blue": ["#2c2a26", "#e8e2d5"],
  },
});
