import { Download, Eye, FileText, Printer } from "lucide-react";
import { useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { type SheetTab, useWorkbenchStore } from "../lib/useWorkbenchStore";
import { ApprovalPreviewModal } from "./ApprovalPreviewModal";
import { InvoiceInspectorPanel } from "./InvoiceInspectorPanel";
import { StudioDeliveryBar } from "./StudioDeliveryBar";
import { EditableReimbursementSheet } from "./sheets/EditableReimbursementSheet";
import { OriginalAttachmentsPrintSection } from "./sheets/OriginalAttachmentsPrintSection";
import { PrintPreviewModal } from "./sheets/PrintPreviewModal";

const MINI_TABS: { key: SheetTab; label: string }[] = [
  { key: "daily", label: "日常" },
  { key: "travel", label: "差旅" },
  { key: "entertainment", label: "招待" },
];

export function StudioPane() {
  const {
    invoices,
    config,
    selectedInvoiceId,
    previewMode,
    setPreviewMode,
    sheetTab,
    setSheetTab,
    printModalOpen,
    setPrintModalOpen,
    artifacts,
  } = useWorkbenchStore(
    useShallow((s) => ({
      invoices: s.invoices,
      config: s.config,
      selectedInvoiceId: s.selectedInvoiceId,
      previewMode: s.previewMode,
      setPreviewMode: s.setPreviewMode,
      sheetTab: s.sheetTab,
      setSheetTab: s.setSheetTab,
      printModalOpen: s.printModalOpen,
      setPrintModalOpen: s.setPrintModalOpen,
      artifacts: s.artifacts,
    })),
  );

  const [approvalModalOpen, setApprovalModalOpen] = useState(false);
  const activeInvoices = invoices.filter((i) => i.status !== "skipped_duplicate");
  const current = invoices.find((i) => i.id === selectedInvoiceId) ?? activeInvoices[0];
  const matched = invoices.filter(
    (i) =>
      i.role !== "uninvoiced_expense" &&
      i.category === sheetTab &&
      (i.status === "confirmed" || i.status === "submitted"),
  );
  const xlsxFile = artifacts.find((a) => a.kind === "xlsx");
  const zipFile = artifacts.find((a) => a.kind === "zip");

  return (
    <>
      <aside
        style={{ contain: "layout style paint" }}
        className={`apple-surface flex h-full flex-col overflow-hidden rounded-[20px] ${
          previewMode === "sheet" && !printModalOpen ? "print-reset" : "no-print"
        }`}
      >
        <div className="no-print flex items-center justify-between border-b border-black/[0.05] px-3.5 py-2.5">
          <div className="grid w-full grid-cols-2 rounded-[11px] bg-black/[0.05] p-0.5">
            <button
              type="button"
              onClick={() => setPreviewMode("invoice")}
              className={`apple-ease inline-flex items-center justify-center gap-1.5 rounded-[9px] py-1.5 text-[11.5px] font-medium ${
                previewMode === "invoice"
                  ? "bg-white text-[#1d1d1f] shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
                  : "text-[#6e6e73] hover:text-[#1d1d1f]"
              }`}
            >
              <FileText className="h-3.5 w-3.5" />
              票据操作
            </button>
            <button
              type="button"
              onClick={() => setPreviewMode("sheet")}
              className={`apple-ease inline-flex items-center justify-center gap-1.5 rounded-[9px] py-1.5 text-[11.5px] font-medium ${
                previewMode === "sheet"
                  ? "bg-white text-[#1d1d1f] shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
                  : "text-[#6e6e73] hover:text-[#1d1d1f]"
              }`}
            >
              <Printer className="h-3.5 w-3.5" />
              贴票单与打印
            </button>
          </div>
        </div>

        {previewMode === "invoice" ? (
          <div className="no-print flex-1 overflow-y-auto p-3.5">
            <InvoiceInspectorPanel current={current} />
          </div>
        ) : (
          <div className="print-reset flex flex-1 flex-col overflow-hidden">
            <div className="no-print flex flex-wrap items-center justify-between gap-1.5 border-b border-black/[0.05] bg-[#fbfbfd] px-3 py-2">
              <div className="flex rounded-full bg-black/[0.05] p-0.5 text-[11px]">
                {MINI_TABS.map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setSheetTab(t.key)}
                    className={`apple-ease rounded-full px-2.5 py-0.5 font-medium ${
                      sheetTab === t.key
                        ? "bg-white text-[#1d1d1f] shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
                        : "text-[#6e6e73]"
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setPrintModalOpen(true)}
                  className="apple-ease inline-flex items-center gap-1 rounded-full border border-black/[0.08] bg-white px-2.5 py-1 text-[11px] font-medium text-[#1d1d1f] hover:bg-[#f5f5f7]"
                >
                  <Eye className="h-3 w-3 text-[#6e6e73]" />
                  打印预览
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="apple-ease inline-flex items-center gap-1 rounded-full bg-[#0071e3] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#0077ed] active:scale-[0.97]"
                >
                  <Printer className="h-3 w-3" />
                  打印成册
                </button>
              </div>
            </div>

            <div className="print-reset flex-1 overflow-auto bg-[#fbfbfd] p-3">
              <div className="print-reset min-w-[540px] rounded-xl border border-black/[0.06] bg-white shadow-xs">
                <EditableReimbursementSheet tab={sheetTab} invoices={matched} config={config} />
              </div>
              <div className="print-reset min-w-[540px]">
                <OriginalAttachmentsPrintSection invoices={matched} layout="2up" compact />
              </div>
            </div>

            {(xlsxFile || zipFile) && (
              <div className="no-print flex items-center justify-between gap-2 border-t border-black/[0.05] bg-[#fbfbfd] px-3.5 py-1.5 text-[11px] text-[#86868b]">
                <span>本批次归档导出</span>
                <div className="flex items-center gap-1">
                  {xlsxFile && (
                    <a
                      href={xlsxFile.url}
                      download={xlsxFile.name}
                      className="apple-ease inline-flex items-center gap-1 rounded-md px-2 py-1 text-[#6e6e73] hover:bg-black/[0.04] hover:text-[#1d1d1f]"
                    >
                      <Download className="h-3 w-3 text-[#86868b]" />
                      明细表
                    </a>
                  )}
                  {zipFile && (
                    <a
                      href={zipFile.url}
                      download={zipFile.name}
                      className="apple-ease inline-flex items-center gap-1 rounded-md px-2 py-1 text-[#6e6e73] hover:bg-black/[0.04] hover:text-[#1d1d1f]"
                    >
                      <Download className="h-3 w-3 text-[#86868b]" />
                      归档包
                    </a>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        <StudioDeliveryBar onOpenApprovalPreview={() => setApprovalModalOpen(true)} />
      </aside>

      <PrintPreviewModal />
      <ApprovalPreviewModal open={approvalModalOpen} onClose={() => setApprovalModalOpen(false)} />
    </>
  );
}
