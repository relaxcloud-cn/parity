import { FolderInput, Loader2, RefreshCw, ShieldCheck } from "lucide-react";
import { useRef, useState } from "react";
import { isTauriRuntime } from "../lib/agentBridge";
import { UPLOAD_ACCEPT, uploadLocalFiles } from "../lib/uploadApi";
import { useWorkbenchStore } from "../lib/useWorkbenchStore";
import type { NavSection } from "../types/agui";
import { FxRatePopover } from "./FxRatePopover";

const SECTION_TITLE: Record<NavSection, string> = {
  workbench: "报销工作台",
  batches: "报销批次",
  approvals: "审批与台账",
  memory: "归类规则",
  usage: "运行监控与开销",
  settings: "偏好设置",
};

export function TopBar() {
  const { activeNav, activeSessionTitle, setActiveNav, startPrompt, desktopStatus } =
    useWorkbenchStore();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const isTauri = isTauriRuntime();
  const runtimeLabel = isTauri ? "桌面端" : desktopStatus ? "服务已连接" : "演示模式";
  const llmReady = Boolean(desktopStatus?.hasLlm);

  const runInWorkbench = (prompt: string) => {
    setActiveNav("workbench");
    void startPrompt(prompt);
  };

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      const uploaded = await uploadLocalFiles(files);
      if (uploaded.length > 0) {
        setActiveNav("workbench");
        void startPrompt("请解析刚刚上传的本地票据/图片并完成核验与防重入账", uploaded);
      }
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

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

        {activeNav !== "batches" && (
          <>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={UPLOAD_ACCEPT}
              onChange={(e) => void handleFilesSelected(e.target.files)}
              className="hidden"
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="apple-ease inline-flex items-center gap-1.5 rounded-full bg-[#0071e3] px-4 py-1.5 text-[12px] font-medium text-white shadow-[0_1px_2px_rgba(0,113,227,0.3)] hover:bg-[#0077ed] active:scale-[0.98] disabled:opacity-50"
            >
              {uploading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-white" />
              ) : (
                <FolderInput className="h-3.5 w-3.5 text-white/90" />
              )}
              {uploading ? "上传中…" : "导入本地票据"}
            </button>

            {desktopStatus?.hasFeishuMail && (
              <button
                type="button"
                onClick={() =>
                  runInWorkbench("同步近 30 日企业邮箱中的发票并执行重复报销核验与归类")
                }
                className="apple-ease inline-flex items-center gap-1.5 rounded-full border border-black/[0.08] bg-white px-3.5 py-1.5 text-[12px] font-medium text-[#1d1d1f] hover:bg-[#f5f5f7] active:scale-[0.98]"
              >
                <RefreshCw className="h-3.5 w-3.5 text-[#6e6e73]" />
                同步邮箱票据
              </button>
            )}
          </>
        )}
      </div>
    </header>
  );
}
