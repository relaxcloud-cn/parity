import { useEffect } from "react";
import { AgentStreamPane } from "./components/AgentStreamPane";
import { NavRail } from "./components/NavRail";
import { SourcesPane } from "./components/SourcesPane";
import { StudioPane } from "./components/StudioPane";
import { TopBar } from "./components/TopBar";
import { OriginalFilePreviewModal } from "./components/sheets/OriginalFilePreviewModal";
import { ApprovalHistoryView } from "./components/views/ApprovalHistoryView";
import { BatchesHomeView } from "./components/views/BatchesHomeView";
import { MemoryView } from "./components/views/MemoryView";
import { SettingsView } from "./components/views/SettingsView";
import { UsageMonitorView } from "./components/views/UsageMonitorView";
import { useWorkbenchStore } from "./lib/useWorkbenchStore";

export function App() {
  const { activeNav, hydrateFromBackend } = useWorkbenchStore();

  useEffect(() => {
    void hydrateFromBackend();
  }, [hydrateFromBackend]);

  return (
    <div className="print-reset flex h-screen flex-col overflow-hidden bg-[#f5f5f7] text-[#1d1d1f]">
      <TopBar />

      <div className="print-reset flex flex-1 overflow-hidden">
        <NavRail />

        <main className="print-reset min-w-0 flex-1 overflow-hidden p-3.5 pl-1">
          {activeNav === "batches" && <BatchesHomeView />}
          {activeNav === "workbench" && (
            <div className="print-reset grid h-full grid-cols-[29fr_43fr_28fr] gap-3.5 overflow-hidden">
              <SourcesPane />
              <AgentStreamPane />
              <StudioPane />
            </div>
          )}
          {activeNav === "approvals" && <ApprovalHistoryView />}
          {activeNav === "memory" && <MemoryView />}
          {activeNav === "usage" && <UsageMonitorView />}
          {activeNav === "settings" && <SettingsView />}
        </main>
      </div>
      <OriginalFilePreviewModal />
    </div>
  );
}
