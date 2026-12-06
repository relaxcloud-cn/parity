import {
  AlertTriangle,
  CheckCheck,
  Download,
  FileSpreadsheet,
  Printer,
  Send,
  Sparkles,
} from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { useWorkbenchStore } from "../lib/useWorkbenchStore";

export function NextStepBar() {
  const {
    invoices,
    artifacts,
    running,
    timeline,
    desktopStatus,
    startPrompt,
    updateInvoiceStatus,
    openPrintPreview,
    setPreviewMode,
  } = useWorkbenchStore(
    useShallow((s) => ({
      invoices: s.invoices,
      artifacts: s.artifacts,
      running: s.running,
      timeline: s.timeline,
      desktopStatus: s.desktopStatus,
      startPrompt: s.startPrompt,
      updateInvoiceStatus: s.updateInvoiceStatus,
      openPrintPreview: s.openPrintPreview,
      setPreviewMode: s.setPreviewMode,
    })),
  );

  if (running) return null;
  const last = timeline[timeline.length - 1];
  // 正在展示待点击的交互卡片时，不额外堆叠底部推荐条
  if (last?.kind === "card" && last.state === "pending") return null;

  const duplicateRows = invoices.filter((i) => i.status === "duplicate_suspected");
  const pendingRows = invoices.filter((i) => i.status === "pending" || i.status === "needs_input");
  const confirmedRows = invoices.filter((i) => i.status === "confirmed");
  const latestZip = artifacts.find((a) => a.kind === "zip");

  const hasActions =
    duplicateRows.length > 0 ||
    pendingRows.length > 0 ||
    confirmedRows.length > 0 ||
    (invoices.length === 0 && Boolean(desktopStatus?.hasFeishuMail));

  if (!hasActions) return null;

  return (
    <div className="apple-enter flex flex-wrap items-center gap-1.5 border-t border-black/[0.04] bg-[#fbfbfd]/90 px-4 pt-2 pb-1">
      <span className="mr-0.5 inline-flex items-center gap-1 text-[10.5px] font-medium text-[#86868b]">
        <Sparkles className="h-3 w-3 text-[#0071e3]" />
        下一步
      </span>

      {duplicateRows.length > 0 && (
        <button
          type="button"
          onClick={() =>
            void startPrompt(
              `当前有 ${duplicateRows.length} 笔疑似重复报销票据，请逐笔展示重复原因并弹出确认卡片`,
            )
          }
          className="apple-ease inline-flex items-center gap-1 rounded-full border border-[#ff3b30]/25 bg-[#ff3b30]/[0.07] px-2.5 py-1 text-[11px] font-medium text-[#c92a2a] hover:bg-[#ff3b30]/[0.13] active:scale-[0.98]"
        >
          <AlertTriangle className="h-3 w-3" />
          核对疑似重复（{duplicateRows.length}）
        </button>
      )}

      {pendingRows.length > 0 && (
        <button
          type="button"
          onClick={() =>
            void updateInvoiceStatus(
              pendingRows.map((r) => r.id),
              "confirmed",
            )
          }
          className="apple-ease inline-flex items-center gap-1 rounded-full border border-[#34c759]/30 bg-[#34c759]/10 px-2.5 py-1 text-[11px] font-medium text-[#1d7a36] hover:bg-[#34c759]/18 active:scale-[0.98]"
        >
          <CheckCheck className="h-3 w-3" />
          一键确认全部待核验（{pendingRows.length} 笔）
        </button>
      )}

      {confirmedRows.length > 0 && (
        <>
          <button
            type="button"
            onClick={openPrintPreview}
            className="apple-ease inline-flex items-center gap-1 rounded-full border border-[#0071e3]/25 bg-[#0071e3]/[0.08] px-2.5 py-1 text-[11px] font-medium text-[#0071e3] hover:bg-[#0071e3]/[0.15] active:scale-[0.98]"
          >
            <Printer className="h-3 w-3" />
            预览与打印贴票单
          </button>

          {latestZip ? (
            <a
              href={latestZip.url}
              download={latestZip.name}
              className="apple-ease inline-flex items-center gap-1 rounded-full border border-black/[0.08] bg-white px-2.5 py-1 text-[11px] font-medium text-[#1d1d1f] hover:bg-[#f5f5f7] active:scale-[0.98]"
            >
              <Download className="h-3 w-3 text-[#6e6e73]" />
              下载归档包（ZIP）
            </a>
          ) : (
            <button
              type="button"
              onClick={() => {
                setPreviewMode("sheet");
                void startPrompt("为当前所有已确认可报销票据生成贴票单、汇总表与归档包");
              }}
              className="apple-ease inline-flex items-center gap-1 rounded-full border border-black/[0.08] bg-white px-2.5 py-1 text-[11px] font-medium text-[#1d1d1f] hover:bg-[#f5f5f7] active:scale-[0.98]"
            >
              <FileSpreadsheet className="h-3 w-3 text-[#6e6e73]" />
              生成贴票单与归档包
            </button>
          )}

          {pendingRows.length === 0 && (
            <button
              type="button"
              onClick={() =>
                void updateInvoiceStatus(
                  confirmedRows.map((r) => r.id),
                  "submitted",
                )
              }
              className="apple-ease inline-flex items-center gap-1 rounded-full border border-black/[0.08] bg-white px-2.5 py-1 text-[11px] font-medium text-[#424245] hover:bg-[#f5f5f7] hover:text-[#1d1d1f] active:scale-[0.98]"
            >
              <Send className="h-3 w-3 text-[#6e6e73]" />
              全部标记已报销（入防重台账）
            </button>
          )}
        </>
      )}

      {invoices.length === 0 && desktopStatus?.hasFeishuMail && (
        <button
          type="button"
          onClick={() => void startPrompt("同步近 30 日企业邮箱发票并执行合规与重复报销核验")}
          className="apple-ease inline-flex items-center gap-1 rounded-full border border-[#0071e3]/25 bg-[#0071e3]/[0.08] px-2.5 py-1 text-[11px] font-medium text-[#0071e3] hover:bg-[#0071e3]/[0.15] active:scale-[0.98]"
        >
          同步近 30 日邮箱发票
        </button>
      )}
    </div>
  );
}
