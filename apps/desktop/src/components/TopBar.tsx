import { ShieldCheck } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { isTauriRuntime } from "../lib/agentBridge";
import { useWorkbenchStore } from "../lib/useWorkbenchStore";
import type { NavSection } from "../types/agui";
import { FxRatePopover } from "./FxRatePopover";

const SECTION_TITLE: Record<NavSection, string> = {
  workbench: "报销工作台",
  batches: "报销批次",
  approvals: "已报销台账",
  memory: "报销习惯",
  usage: "运行监控与开销",
  settings: "偏好设置",
};

export function TopBar() {
  const { activeNav, activeSessionTitle, setActiveNav, desktopStatus } = useWorkbenchStore(
    useShallow((s) => ({
      activeNav: s.activeNav,
      activeSessionTitle: s.activeSessionTitle,
      setActiveNav: s.setActiveNav,
      desktopStatus: s.desktopStatus,
    })),
  );
  const isTauri = isTauriRuntime();
  const runtimeLabel = isTauri ? "桌面端" : desktopStatus ? "服务已连接" : "演示模式";
  const llmReady = Boolean(desktopStatus?.hasLlm);

  return (
    <header className="no-print apple-vibrancy z-10 flex h-13 shrink-0 items-center justify-between border-b border-black/[0.06] px-5">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => setActiveNav("batches")}
          className="flex items-center gap-2.5 text-left hover:opacity-85"
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-[9px] bg-[#1d1d1f] text-white shadow-xs">
            <ShieldCheck className="h-3.5 w-3.5" />
          </span>
          <span className="text-[13px] font-semibold tracking-[-0.01em] text-[#1d1d1f]">
            智能票据工作台
          </span>
        </button>
        <span className="text-black/15">/</span>
        {activeNav === "workbench" ? (
          <div className="flex items-center gap-2 text-[13px]">
            <button
              type="button"
              onClick={() => setActiveNav("batches")}
              className="font-medium text-[#6e6e73] hover:text-[#1d1d1f]"
            >
              全部批次
            </button>
            <span className="text-black/15">/</span>
            <span className="max-w-[220px] truncate font-semibold text-[#1d1d1f]">
              {activeSessionTitle}
            </span>
          </div>
        ) : (
          <span className="text-[13px] font-medium text-[#6e6e73]">{SECTION_TITLE[activeNav]}</span>
        )}
      </div>

      <div className="flex items-center gap-2">
        <FxRatePopover />
        <button
          type="button"
          onClick={() => setActiveNav("settings")}
          className="apple-ease hidden items-center gap-2 rounded-full border border-black/[0.07] bg-white/80 px-3 py-1.5 text-[11px] font-medium text-[#424245] hover:bg-white sm:inline-flex"
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              llmReady ? "bg-[#34c759]" : desktopStatus ? "bg-[#ff9500]" : "bg-[#8e8e93]"
            }`}
          />
          <span>{runtimeLabel}</span>
          {desktopStatus && (
            <>
              <span className="text-black/15">|</span>
              <span className={desktopStatus.hasFeishuMail ? "text-[#1d1d1f]" : "text-[#6e6e73]"}>
                {desktopStatus.hasFeishuMail ? "企业邮箱已连接" : "本地模式"}
              </span>
            </>
          )}
        </button>
      </div>
    </header>
  );
}
