import { FolderInput, RefreshCw, ShieldCheck } from "lucide-react";
import { isTauriRuntime } from "../lib/agentBridge";
import { useWorkbenchStore } from "../lib/useWorkbenchStore";
import type { NavSection } from "../types/agui";

const SECTION_TITLE: Record<NavSection, string> = {
  workbench: "报销工作台",
  print: "单据与打印",
  approvals: "审批与台账",
  memory: "归类规则",
  usage: "运行监控与开销",
  settings: "偏好设置",
};

export function TopBar() {
  const { activeNav, setActiveNav, startPrompt, desktopStatus } = useWorkbenchStore();
  const isTauri = isTauriRuntime();
  const runtimeLabel = isTauri ? "桌面端" : desktopStatus ? "服务已连接" : "演示模式";
  const allReady = Boolean(desktopStatus?.hasFeishuMail && desktopStatus?.hasLlm);

  const runInWorkbench = (prompt: string) => {
    setActiveNav("workbench");
    void startPrompt(prompt);
  };

  return (
    <header className="no-print apple-vibrancy z-10 flex h-13 shrink-0 items-center justify-between border-b border-black/[0.06] px-5">
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2.5">
          <span className="flex h-7 w-7 items-center justify-center rounded-[9px] bg-[#1d1d1f] text-white shadow-xs">
            <ShieldCheck className="h-3.5 w-3.5" />
          </span>
          <span className="text-[13px] font-semibold tracking-[-0.01em] text-[#1d1d1f]">
            智能票据工作台
          </span>
        </div>
        <span className="text-black/15">/</span>
        <span className="text-[13px] font-medium text-[#6e6e73]">{SECTION_TITLE[activeNav]}</span>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setActiveNav("settings")}
          className="apple-ease hidden items-center gap-2 rounded-full border border-black/[0.07] bg-white/80 px-3 py-1.5 text-[11px] font-medium text-[#424245] hover:bg-white sm:inline-flex"
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              allReady ? "bg-[#34c759]" : desktopStatus ? "bg-[#ff9500]" : "bg-[#8e8e93]"
            }`}
          />
          <span>{runtimeLabel}</span>
          {desktopStatus && (
            <>
              <span className="text-black/15">|</span>
              <span className={desktopStatus.hasFeishuMail ? "text-[#1d1d1f]" : "text-[#b25000]"}>
                {desktopStatus.hasFeishuMail ? "企业邮箱已连接" : "未授权企业邮箱"}
              </span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={() => runInWorkbench("核验并归类本地导入的发票文件")}
          className="apple-ease inline-flex items-center gap-1.5 rounded-full border border-black/[0.08] bg-white px-3.5 py-1.5 text-[12px] font-medium text-[#1d1d1f] hover:bg-[#f5f5f7] active:scale-[0.98]"
        >
          <FolderInput className="h-3.5 w-3.5 text-[#6e6e73]" />
          导入本地票据
        </button>

        <button
          type="button"
          onClick={() => runInWorkbench("同步近 30 日企业邮箱中的发票并执行重复报销核验与归类")}
          className="apple-ease inline-flex items-center gap-1.5 rounded-full bg-[#0071e3] px-4 py-1.5 text-[12px] font-medium text-white shadow-[0_1px_2px_rgba(0,113,227,0.3)] hover:bg-[#0077ed] active:scale-[0.98]"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          同步并核验票据
        </button>
      </div>
    </header>
  );
}
