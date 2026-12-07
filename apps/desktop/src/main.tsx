import { Theme } from "@astryxdesign/core/theme";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./index.css";
import { initBackendBridge } from "./lib/backendUrl";
import { getThemePreset, useThemeStore } from "./lib/theme";

function Root() {
  const themeId = useThemeStore((s) => s.themeId);
  const colorMode = useThemeStore((s) => s.colorMode);
  const preset = getThemePreset(themeId);

  return (
    <Theme theme={preset.theme} mode={colorMode}>
      <App />
    </Theme>
  );
}

async function bootstrap() {
  await initBackendBridge();
  const rootEl = document.getElementById("root");
  if (rootEl) {
    createRoot(rootEl).render(<Root />);
  }
}

void bootstrap();
