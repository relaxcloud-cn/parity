import { Eye, FileText, Loader2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { type PrintAttachmentPage, fetchInvoicePrintPages } from "../../lib/agentBridge";
import { useWorkbenchStore } from "../../lib/useWorkbenchStore";
import type { InvoiceRow } from "../../types/agui";

export type PrintLayoutMode = "2up" | "1up";

interface Props {
  invoices: InvoiceRow[];
  layout: PrintLayoutMode;
  compact?: boolean;
  onPageCountChange?: (count: number) => void;
}

function chunkPages(pages: PrintAttachmentPage[], perSheet: number): PrintAttachmentPage[][] {
  const out: PrintAttachmentPage[][] = [];
  for (let i = 0; i < pages.length; i += perSheet) {
    out.push(pages.slice(i, i + perSheet));
  }
  return out;
}

export function OriginalAttachmentsPrintSection({
  invoices,
  layout,
  compact = false,
  onPageCountChange,
}: Props) {
  const { openOriginalPreview } = useWorkbenchStore();
  const [pages, setPages] = useState<PrintAttachmentPage[]>([]);
  const [loading, setLoading] = useState(false);

  const idsKey = useMemo(() => invoices.map((i) => i.id).join(","), [invoices]);

  useEffect(() => {
    const ids = idsKey ? idsKey.split(",") : [];
    if (ids.length === 0) {
      setPages([]);
      onPageCountChange?.(0);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void fetchInvoicePrintPages(ids).then((list) => {
      if (cancelled) return;
      setPages(list);
      onPageCountChange?.(list.length);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [idsKey, onPageCountChange]);

  const perSheet = layout === "2up" ? 2 : 1;
  const sheets = useMemo(() => chunkPages(pages, perSheet), [pages, perSheet]);

  if (loading) {
    return (
      <div className="no-print mx-auto mt-4 flex max-w-[794px] items-center justify-center gap-2 rounded-xl border border-dashed border-black/[0.1] bg-white/80 py-8 text-[12px] text-[#6e6e73]">
        <Loader2 className="h-4 w-4 animate-spin text-[#3b5bdb]" />
        正在渲染原始发票与配套行程单…
      </div>
    );
  }

  if (pages.length === 0) {
    return null;
  }

  return (
    <div className={compact ? "mt-3 space-y-3" : "mt-5 space-y-5"}>
      <div className="no-print mx-auto flex max-w-[794px] flex-wrap items-center justify-between gap-1 px-1 text-[11.5px] text-secondary">
        <span className="font-medium text-primary">
          随单装订原始附件（共 {pages.length} 联 ·{" "}
          {layout === "2up"
            ? `A4 每页两张，共 ${sheets.length} 页`
            : `A4 每页一张，共 ${sheets.length} 页`}
          ）
        </span>
        <span>打印时将自动分页紧随报销单输出</span>
      </div>

      {sheets.map((sheet, sheetIdx) => (
        <section
          key={sheet.map((p) => p.id).join("|")}
          className={`print-page-break print-reset mx-auto max-w-[794px] rounded-xl border border-black/[0.08] bg-white shadow-[0_6px_24px_rgba(0,0,0,0.06)] ${
            compact ? "p-3" : "p-5"
          }`}
        >
          <div className={layout === "2up" ? "space-y-4" : "space-y-2"}>
            {sheet.map((page, slotIdx) => {
              const seq = sheetIdx * perSheet + slotIdx + 1;
              return (
                <div
                  key={page.id}
                  className={
                    slotIdx > 0
                      ? "print-slot-divider border-t border-dashed border-black/[0.18] pt-3.5"
                      : ""
                  }
                >
                  <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px] text-[#424245]">
                    <span className="truncate font-medium">
                      附单据 #{seq} · {page.docLabel}
                      {page.totalPages > 1 ? `（第 ${page.pageNumber}/${page.totalPages} 页）` : ""}
                      {" · "}
                      {page.vendor} · {page.serviceDate} · ¥{page.amountYuan}
                    </span>
                    <button
                      type="button"
                      onClick={() => openOriginalPreview(page.invoiceId)}
                      className="no-print inline-flex shrink-0 items-center gap-1 text-[#3b5bdb] hover:underline"
                    >
                      <Eye className="h-3 w-3" />
                      大图查看
                    </button>
                  </div>

                  {page.kind === "image" && page.imageUrl ? (
                    <div className="flex justify-center rounded-lg border border-black/[0.06] bg-white p-1.5 print:border-0 print:p-0">
                      <img
                        src={page.imageUrl}
                        alt={`${page.docLabel} - ${page.filename}`}
                        className={`h-auto w-full object-contain ${
                          layout === "2up" ? "print-img-2up" : "print-img-1up"
                        }`}
                      />
                    </div>
                  ) : (
                    <div className="flex items-center justify-between rounded-lg border border-black/[0.15] bg-[#f8fafc] p-4 text-[12px]">
                      <div className="flex items-center gap-3">
                        <FileText className="h-5 w-5 text-[#6e6e73]" />
                        <div>
                          <div className="font-semibold text-[#1d1d1f]">
                            {page.vendor} · ¥{page.amountYuan}
                          </div>
                          <div className="text-[11px] text-[#6e6e73]">
                            {page.filename} · 业务日期 {page.serviceDate}（OFD 电子票据原件）
                          </div>
                        </div>
                      </div>
                      <a
                        href={page.originalUrl}
                        download={page.filename}
                        className="no-print rounded-full border border-black/[0.1] bg-white px-3 py-1 text-[11px] font-medium text-[#3b5bdb] hover:bg-[#f1f4f8]"
                      >
                        下载原件
                      </a>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
