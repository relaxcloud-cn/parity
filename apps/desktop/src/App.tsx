import { useEffect } from "react";
import { AgentStreamPane } from "./components/AgentStreamPane";
import { NavRail } from "./components/NavRail";
import { SourcesPane } from "./components/SourcesPane";
import { StudioPane } from "./components/StudioPane";
import { TopBar } from "./components/TopBar";
import { ApprovalHistoryView } from "./components/views/ApprovalHistoryView";
import { MemoryView } from "./components/views/MemoryView";
import { PrintCenterView } from "./components/views/PrintCenterView";
import { SettingsView } from "./components/views/SettingsView";
import { UsageMonitorView } from "./components/views/UsageMonitorView";
import { useWorkbenchStore } from "./lib/useWorkbenchStore";

export function App() {
  const { activeNav, hydrateFromBackend } = useWorkbenchStore();

  useEffect(() => {
    void hydrateFromBackend();
  }, [hydrateFromBackend]);

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#f5f5f7] text-[#1d1d1f]">
      <TopBar />

      <div className="flex flex-1 overflow-hidden">
        <NavRail />

        <main className="min-w-0 flex-1 overflow-hidden p-3.5 pl-1">
          {activeNav === "workbench" && (
            <div className="grid h-full grid-cols-[29fr_43fr_28fr] gap-3.5 overflow-hidden">
              <SourcesPane />
              <AgentStreamPane />
              <StudioPane />
            </div>
          )}
          {activeNav === "print" && <PrintCenterView />}
          {activeNav === "approvals" && <ApprovalHistoryView />}
          {activeNav === "memory" && <MemoryView />}
          {activeNav === "usage" && <UsageMonitorView />}
          {activeNav === "settings" && <SettingsView />}
        </main>
      </div>
    </div>
  );
}
