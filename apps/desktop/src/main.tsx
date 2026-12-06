import { Theme } from "@astryxdesign/core/theme";
import { neutralTheme } from "@astryxdesign/theme-neutral/built";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./index.css";
import { initTheme } from "./lib/theme";

initTheme();

const rootEl = document.getElementById("root");
if (rootEl) {
  createRoot(rootEl).render(
    <Theme theme={neutralTheme}>
      <App />
    </Theme>,
  );
}
