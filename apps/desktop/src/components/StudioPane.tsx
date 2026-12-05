import { Download, FileText, Maximize2, Printer } from "lucide-react";
import { useState } from "react";
import { useWorkbenchStore } from "../lib/useWorkbenchStore";
import type { InvoiceCategory, InvoiceRow } from "../types/agui";
import { EditableReimbursementSheet } from "./sheets/EditableReimbursementSheet";

type SheetTab = Exclude<InvoiceCategory, "needs_review">;

const MINI_TABS: { key: SheetTab; label: string }[] = [
  { key: "daily", label: "日常" },
  { key: "travel", label: "差旅" },
  { key: "entertainment", label: "招待" },
];

function InvoiceDetailPanel({ current }: { current: InvoiceRow | undefined }) {
  if (!current) {
    return (
      <div className="mt-6 rounded-2xl border border-dashed border-black/[0.08] p-6 text-center text-[12px] text-[#86868b]">
        在左侧票据清单中选择任意发票以查验结构化明细。
      </div>
    );
  }
  return (
    <div className="apple-enter rounded-[16px] border border-black/[0.06] bg-[#f5f5f7]/70 p-4 text-[12px]">
      <div className="text-[13.5px] font-semibold tracking-[-0.01em] text-[#1d1d1f]">
        {current.vendor}
      </div>
      <div className="apple-num mt-1 text-[22px] font-semibold tracking-[-0.02em] text-[#1d1d1f]">
        ¥{current.amountYuan}
      </div>
      <dl className="mt-3.5 divide-y divide-black/[0.05] rounded-xl bg-white px-3 py-1 text-[11.5px]">
        <div className="flex justify-between py-2">
          <dt className="text-[#86868b]">业务日期</dt>
          <dd className="apple-num font-medium text-[#1d1d1f]">{current.serviceDate}</dd>
        </div>
        <div className="flex justify-between py-2">
          <dt className="text-[#86868b]">发票号码</dt>
          <dd className="apple-num font-medium text-[#1d1d1f]">{current.invoiceNumber ?? "—"}</dd>
        </div>
        <div className="flex justify-between py-2">
          <dt className="text-[#86868b]">配套行程单</dt>
          <dd className="font-medium text-[#1d1d1f]">
            {current.hasItinerary ? "已关联" : "无 / 不适用"}
          </dd>
        </div>
      </dl>
      <p className="mt-3 rounded-xl bg-white p-3 text-[11.5px] leading-relaxed text-[#424245]">
        {current.description}
      </p>
    </div>
  );
}

export function StudioPane() {
  const {
    invoices,
    config,
    selectedInvoiceId,
    previewMode,
    setPreviewMode,
    setActiveNav,
    artifacts,
  } = useWorkbenchStore();
  const [sheetTab, setSheetTab] = useState<SheetTab>("daily");

  const current = invoices.find((i) => i.id === selectedInvoiceId) ?? invoices[0];
  const matched = invoices.filter(
    (i) => i.category === sheetTab && (i.status === "confirmed" || i.status === "submitted"),
  );
  const xlsxFile = artifacts.find((a) => a.kind === "xlsx");
  const zipFile = artifacts.find((a) => a.kind === "zip");

  return (
    <aside className="apple-surface flex h-full flex-col overflow-hidden rounded-[20px]">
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
            票据明细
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
            贴票单预览
          </button>
        </div>
      </div>

      {previewMode === "invoice" ? (
        <div className="flex-1 overflow-y-auto p-3.5">
          <InvoiceDetailPanel current={current} />
        </div>
      ) : (
        <div className="flex flex-1 flex-col overflow-hidden">
          <div className="no-print flex items-center justify-between border-b border-black/[0.05] bg-[#fbfbfd] px-3 py-2">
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
            <button
              type="button"
              onClick={() => setActiveNav("print")}
              className="apple-ease inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-medium text-[#0071e3] hover:bg-[#0071e3]/[0.08]"
            >
              <Maximize2 className="h-3 w-3" />
              全屏编辑
            </button>
          </div>

          <div className="flex-1 overflow-auto bg-[#fbfbfd] p-3">
            <div className="min-w-[540px] rounded-xl border border-black/[0.06] bg-white shadow-xs">
              <EditableReimbursementSheet tab={sheetTab} invoices={matched} config={config} />
            </div>
          </div>
        </div>
      )}

      {(xlsxFile || zipFile) && (
        <div className="no-print flex items-center gap-2 border-t border-black/[0.05] bg-[#fbfbfd] px-3.5 py-2.5">
          {xlsxFile && (
            <a
              href={xlsxFile.url}
              download={xlsxFile.name}
              className="apple-ease inline-flex flex-1 items-center justify-center gap-1.5 rounded-full border border-black/[0.09] bg-white py-1.5 text-[11.5px] font-medium text-[#1d1d1f] hover:bg-[#f5f5f7]"
            >
              <Download className="h-3.5 w-3.5 text-[#1d7a36]" />
              导出明细表
            </a>
          )}
          {zipFile && (
            <a
              href={zipFile.url}
              download={zipFile.name}
              className="apple-ease inline-flex flex-1 items-center justify-center gap-1.5 rounded-full border border-black/[0.09] bg-white py-1.5 text-[11.5px] font-medium text-[#1d1d1f] hover:bg-[#f5f5f7]"
            >
              <Download className="h-3.5 w-3.5 text-[#0071e3]" />
              导出归档包
            </a>
          )}
        </div>
      )}
    </aside>
  );
}
