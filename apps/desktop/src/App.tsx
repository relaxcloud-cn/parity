import { useEffect } from "react";
import { useShallow } from "zustand/react/shallow";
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
  const { activeNav, running, hydrateFromBackend, refreshPendingSuggestions } = useWorkbenchStore(
    useShallow((s) => ({
      activeNav: s.activeNav,
      running: s.running,
      hydrateFromBackend: s.hydrateFromBackend,
      refreshPendingSuggestions: s.refreshPendingSuggestions,
    })),
  );

  useEffect(() => {
    void hydrateFromBackend();
    void refreshPendingSuggestions();
  }, [hydrateFromBackend, refreshPendingSuggestions]);

  // 工作台每轮核验完成后，延迟刷新一次待确认习惯建议角标（后台习惯提炼异步产出）
  useEffect(() => {
    if (running) return;
    const t1 = window.setTimeout(() => void refreshPendingSuggestions(), 1500);
    const t2 = window.setTimeout(() => void refreshPendingSuggestions(), 6000);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [running, refreshPendingSuggestions]);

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
