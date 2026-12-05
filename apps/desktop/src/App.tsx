import { FolderInput, Printer, RefreshCw } from "lucide-react";
import { AgentStreamPane } from "./components/AgentStreamPane";
import { LedgerPane } from "./components/LedgerPane";
import { PreviewDrawer } from "./components/PreviewDrawer";
import { isTauriRuntime } from "./lib/agentBridge";
import { useWorkbenchStore } from "./lib/useWorkbenchStore";

export function App() {
  const { startPrompt, setPreviewMode } = useWorkbenchStore();
  const runtimeLabel = isTauriRuntime() ? "Tauri Native" : "Web Preview";

  return (
    <div className="flex h-screen flex-col overflow-hidden">
      <header className="no-print flex items-center justify-between border-b border-slate-200 bg-white px-4 py-2.5">
        <div className="flex items-center gap-2.5">
          <span className="text-sm font-bold tracking-tight text-slate-900">Invoice Agent</span>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
            {runtimeLabel}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void startPrompt("帮我找 11 月的发票并查重整理")}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            一键整理发票
          </button>
          <button
            type="button"
            onClick={() => setPreviewMode("sheet")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Printer className="h-3.5 w-3.5" />
            打印中心
          </button>
          <button
            type="button"
            onClick={() => void startPrompt("检查本地拖入的发票文件")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <FolderInput className="h-3.5 w-3.5" />
            导入本地票
          </button>
        </div>
      </header>

      <main className="grid flex-1 grid-cols-[34%_38%_28%] overflow-hidden">
        <AgentStreamPane />
        <LedgerPane />
        <PreviewDrawer />
      </main>
    </div>
  );
}
