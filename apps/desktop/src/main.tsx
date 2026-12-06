import { Theme } from "@astryxdesign/core/theme";
import { neutralTheme } from "@astryxdesign/theme-neutral/built";
import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./index.css";
import { syncApplePresetAttribute, useThemeStore } from "./lib/theme";

function Root() {
  const themeId = useThemeStore((s) => s.themeId);
  const colorMode = useThemeStore((s) => s.colorMode);

  useEffect(() => {
    syncApplePresetAttribute(themeId);
  }, [themeId]);

  return (
    <Theme theme={neutralTheme} mode={colorMode}>
      <App />
    </Theme>
  );
}

const rootEl = document.getElementById("root");
if (rootEl) {
  createRoot(rootEl).render(<Root />);
}
