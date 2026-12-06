import { Download, FileSpreadsheet, Package, Paperclip, Printer, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { type SheetTab, useWorkbenchStore } from "../../lib/useWorkbenchStore";
import { EditableReimbursementSheet } from "./EditableReimbursementSheet";
import {
  OriginalAttachmentsPrintSection,
  type PrintLayoutMode,
} from "./OriginalAttachmentsPrintSection";

const SHEET_TABS: { key: SheetTab; label: string; sheetName: string }[] = [
  { key: "daily", label: "日常费用", sheetName: "费用报销单" },
  { key: "travel", label: "差旅费用", sheetName: "差旅费报销表" },
  { key: "entertainment", label: "业务招待费", sheetName: "招待费申请表" },
];

export function PrintPreviewModal() {
  const {
    invoices,
    config,
    artifacts,
    sheetTab,
    setSheetTab,
    printModalOpen,
    setPrintModalOpen,
    startPrompt,
  } = useWorkbenchStore(
    useShallow((s) => ({
      invoices: s.invoices,
      config: s.config,
      artifacts: s.artifacts,
      sheetTab: s.sheetTab,
      setSheetTab: s.setSheetTab,
      printModalOpen: s.printModalOpen,
      setPrintModalOpen: s.setPrintModalOpen,
      startPrompt: s.startPrompt,
    })),
  );
  const [includeOriginals, setIncludeOriginals] = useState(true);
  const [layout, setLayout] = useState<PrintLayoutMode>("2up");
  const [attachmentPages, setAttachmentPages] = useState(0);

  useEffect(() => {
    if (!printModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPrintModalOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [printModalOpen, setPrintModalOpen]);

  if (!printModalOpen) return null;

  const activeMeta = SHEET_TABS.find((t) => t.key === sheetTab) ?? SHEET_TABS[0];
  const matched = invoices.filter(
    (i) => i.category === sheetTab && (i.status === "confirmed" || i.status === "submitted"),
  );
  const xlsxFile = artifacts.find((a) => a.kind === "xlsx");
  const zipFile = artifacts.find((a) => a.kind === "zip");

  return (
    <div className="print-reset fixed inset-0 z-50 flex flex-col bg-black/35 backdrop-blur-[3px]">
      <div className="no-print flex flex-wrap items-center justify-between gap-2.5 border-b border-black/[0.08] bg-white/95 px-5 py-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex rounded-[12px] bg-black/[0.05] p-0.5">
            {SHEET_TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setSheetTab(t.key)}
                className={`apple-ease rounded-[10px] px-3.5 py-1.5 text-[12px] font-medium ${
                  sheetTab === t.key
                    ? "bg-white text-[#1d1d1f] shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
                    : "text-[#6e6e73] hover:text-[#1d1d1f]"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setIncludeOriginals((v) => !v)}
            className={`apple-ease inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11.5px] font-medium ${
              includeOriginals
                ? "border-[#0071e3]/35 bg-[#0071e3]/10 text-[#0071e3]"
                : "border-black/[0.08] bg-white text-[#6e6e73] hover:text-[#1d1d1f]"
            }`}
          >
            <Paperclip className="h-3.5 w-3.5" />
            附带原始发票{includeOriginals && attachmentPages > 0 ? ` (${attachmentPages}联)` : ""}
          </button>

          {includeOriginals && (
            <div className="flex rounded-full bg-black/[0.05] p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setLayout("2up")}
                className={`apple-ease rounded-full px-2.5 py-1 font-medium ${
                  layout === "2up"
                    ? "bg-white text-[#1d1d1f] shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
                    : "text-[#6e6e73]"
                }`}
              >
                每页两张
              </button>
              <button
                type="button"
                onClick={() => setLayout("1up")}
                className={`apple-ease rounded-full px-2.5 py-1 font-medium ${
                  layout === "1up"
                    ? "bg-white text-[#1d1d1f] shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
                    : "text-[#6e6e73]"
                }`}
              >
                每页一张
              </button>
            </div>
          )}

          <span className="hidden text-[11.5px] text-[#86868b] xl:inline">
            {activeMeta?.sheetName} · 点击单元格可直接编辑
          </span>
        </div>

        <div className="flex items-center gap-2">
          {xlsxFile && (
            <a
              href={xlsxFile.url}
              download={xlsxFile.name}
              className="apple-ease inline-flex items-center gap-1.5 rounded-full border border-black/[0.08] bg-white px-3 py-1.5 text-[12px] font-medium text-[#1d1d1f] hover:bg-[#f5f5f7]"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-[#1d7a46]" />
              明细表
            </a>
          )}
          {zipFile && (
            <a
              href={zipFile.url}
              download={zipFile.name}
              className="apple-ease inline-flex items-center gap-1.5 rounded-full border border-black/[0.08] bg-white px-3 py-1.5 text-[12px] font-medium text-[#1d1d1f] hover:bg-[#f5f5f7]"
            >
              <Package className="h-3.5 w-3.5 text-[#0071e3]" />
              归档包
            </a>
          )}
          {!xlsxFile && !zipFile && (
            <button
              type="button"
              onClick={() => {
                setPrintModalOpen(false);
                void startPrompt("为当前可报销票据导出报销明细汇总表与票据归档包");
              }}
              className="apple-ease inline-flex items-center gap-1.5 rounded-full border border-black/[0.08] bg-white px-3 py-1.5 text-[12px] font-medium text-[#1d1d1f] hover:bg-[#f5f5f7]"
            >
              <Download className="h-3.5 w-3.5 text-[#6e6e73]" />
              生成归档包
            </button>
          )}
          <button
            type="button"
            onClick={() => window.print()}
            className="apple-ease inline-flex items-center gap-1.5 rounded-full bg-[#0071e3] px-4 py-1.5 text-[12px] font-medium text-white hover:bg-[#0077ed] active:scale-[0.98]"
          >
            <Printer className="h-3.5 w-3.5" />
            {includeOriginals ? "打印成册" : "仅打报销单"}
          </button>
          <button
            type="button"
            onClick={() => setPrintModalOpen(false)}
            title="关闭打印预览 (Esc)"
            className="apple-ease flex h-8 w-8 items-center justify-center rounded-full text-[#6e6e73] hover:bg-black/[0.06] hover:text-[#1d1d1f]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="print-reset flex-1 overflow-auto bg-[#e8e8ed]/90 p-6">
        <div className="print-reset mx-auto max-w-[794px] rounded-xl border border-black/[0.08] bg-white shadow-[0_12px_40px_rgba(0,0,0,0.12)]">
          <EditableReimbursementSheet tab={sheetTab} invoices={matched} config={config} />
        </div>
        {includeOriginals && (
          <OriginalAttachmentsPrintSection
            invoices={matched}
            layout={layout}
            onPageCountChange={setAttachmentPages}
          />
        )}
      </div>
    </div>
  );
}
