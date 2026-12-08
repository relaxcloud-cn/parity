import { AnimatePresence } from "motion/react";
import { useEffect } from "react";
import { useShallow } from "zustand/react/shallow";
import { CloudDownloadAssistBar } from "./components/CloudDownloadAssistBar";
import { NavRail } from "./components/NavRail";
import { TopBar } from "./components/TopBar";
import { UpdateBanner } from "./components/UpdateBanner";
import { WorkbenchSplitLayout } from "./components/WorkbenchSplitLayout";
import { OriginalFilePreviewModal } from "./components/sheets/OriginalFilePreviewModal";
import { AnimatedContent } from "./components/ui/AnimatedContent";
import { P5RStageBackdrop } from "./components/ui/P5RStageBackdrop";
import { ApprovalHistoryView } from "./components/views/ApprovalHistoryView";
import { BatchesHomeView } from "./components/views/BatchesHomeView";
import { InboxView } from "./components/views/InboxView";
import { MemoryView } from "./components/views/MemoryView";
import { SettingsView } from "./components/views/SettingsView";
import { UsageMonitorView } from "./components/views/UsageMonitorView";
import { subscribeCloudInvoiceDownloaded } from "./lib/cloudDownload";
import { useThemeStore } from "./lib/theme";
import { useWorkbenchStore } from "./lib/useWorkbenchStore";

export function App() {
  const themeId = useThemeStore((s) => s.themeId);
  const {
    activeNav,
    running,
    hydrateFromBackend,
    refreshPendingSuggestions,
    refreshInboxCount,
    startPrompt,
  } = useWorkbenchStore(
    useShallow((s) => ({
      activeNav: s.activeNav,
      running: s.running,
      hydrateFromBackend: s.hydrateFromBackend,
      refreshPendingSuggestions: s.refreshPendingSuggestions,
      refreshInboxCount: s.refreshInboxCount,
      startPrompt: s.startPrompt,
    })),
  );

  useEffect(() => {
    void hydrateFromBackend();
    void refreshPendingSuggestions();
    void refreshInboxCount();
  }, [hydrateFromBackend, refreshPendingSuggestions, refreshInboxCount]);

  useEffect(() => {
    return subscribeCloudInvoiceDownloaded(({ invoiceId, savedPath, fileName }) => {
      if (useWorkbenchStore.getState().activeNav === "inbox") return;
      void startPrompt(
        `已在内置窗口完成云端发票下载（文件：${fileName}，本地路径：${savedPath}），请解析该原件并将完整金额、日期、税额和文件路径更新合并到原记录（ID: ${invoiceId}），完成后执行防重核验。`,
      );
    });
  }, [startPrompt]);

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
    <div className="print-reset relative flex h-screen flex-col overflow-hidden bg-body text-primary">
      {themeId === "p5r" && <P5RStageBackdrop />}
      <div className="print-reset relative z-10 flex h-full flex-col overflow-hidden">
        <TopBar />

        <div className="print-reset flex flex-1 overflow-hidden">
          <NavRail />

          <main className="print-reset min-w-0 flex-1 overflow-hidden pt-1 pr-3 pb-3 pl-1">
            <AnimatePresence mode="wait" initial={false}>
              <AnimatedContent
                key={activeNav}
                distance={6}
                duration={0.18}
                scale={0.996}
                className="print-reset h-full"
              >
                {activeNav === "batches" && <BatchesHomeView />}
                {activeNav === "inbox" && <InboxView />}
                {activeNav === "workbench" && <WorkbenchSplitLayout />}
                {activeNav === "approvals" && <ApprovalHistoryView />}
                {activeNav === "memory" && <MemoryView />}
                {activeNav === "usage" && <UsageMonitorView />}
                {activeNav === "settings" && <SettingsView />}
              </AnimatedContent>
            </AnimatePresence>
          </main>
        </div>
      </div>
      <CloudDownloadAssistBar />
      <OriginalFilePreviewModal />
      <UpdateBanner />
    </div>
  );
}
