import { Download, ExternalLink, FileText, Printer } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useWorkbenchStore } from "../lib/useWorkbenchStore";
import type { ArtifactFile, InvoiceRow } from "../types/agui";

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

const A4_PREVIEW_WIDTH = 760;

function SheetPreviewPanel({ htmlSheet }: { htmlSheet: ArtifactFile | undefined }) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(1);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const avail = Math.max(200, el.clientWidth - 16);
      setScale(Math.min(1, avail / A4_PREVIEW_WIDTH));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  if (!htmlSheet) {
    return (
      <div className="m-3.5 rounded-2xl border border-dashed border-black/[0.08] bg-[#f5f5f7]/60 p-6 text-center text-[12px] leading-relaxed text-[#86868b]">
        尚未生成报销贴票单。可在中间向助手发送「生成贴票单与归档包」，生成后此处自动呈现可打印单据。
      </div>
    );
  }
  return (
    <>
      <div className="flex min-w-0 items-center justify-between gap-2 border-b border-black/[0.05] bg-[#fbfbfd] px-3.5 py-2 text-[11.5px]">
        <span className="min-w-0 truncate font-medium text-[#424245]">{htmlSheet.name}</span>
        <a
          href={htmlSheet.url}
          target="_blank"
          rel="noreferrer"
          className="apple-ease inline-flex shrink-0 items-center gap-1 rounded-full bg-[#0071e3] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#0077ed]"
        >
          <ExternalLink className="h-3 w-3" />
          新窗口打印
        </a>
      </div>
      <div ref={containerRef} className="relative flex-1 overflow-auto bg-[#f5f5f7]/50 p-2">
        <div
          style={{
            width: `${A4_PREVIEW_WIDTH * scale}px`,
            height: `${Math.round(1080 * scale)}px`,
            overflow: "hidden",
          }}
          className="mx-auto rounded-lg border border-black/[0.08] bg-white shadow-xs"
        >
          <iframe
            title="报销贴票单预览"
            src={htmlSheet.url}
            style={{
              width: `${A4_PREVIEW_WIDTH}px`,
              height: "1080px",
              transform: `scale(${scale})`,
              transformOrigin: "top left",
            }}
            className="border-0 bg-white"
          />
        </div>
      </div>
    </>
  );
}

export function StudioPane() {
  const { invoices, selectedInvoiceId, previewMode, setPreviewMode, artifacts } =
    useWorkbenchStore();
  const current = invoices.find((i) => i.id === selectedInvoiceId) ?? invoices[0];
  const htmlSheet = artifacts.find((a) => a.kind === "html");
  const xlsxFile = artifacts.find((a) => a.kind === "xlsx");
  const zipFile = artifacts.find((a) => a.kind === "zip");

  return (
    <aside className="apple-surface flex h-full min-w-0 flex-col overflow-hidden rounded-[20px]">
      <div className="flex items-center justify-between border-b border-black/[0.05] px-3.5 py-2.5">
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
          <SheetPreviewPanel htmlSheet={htmlSheet} />
        </div>
      )}

      {(xlsxFile || zipFile) && (
        <div className="flex items-center gap-2 border-t border-black/[0.05] bg-[#fbfbfd] px-3.5 py-2.5">
          {xlsxFile && (
            <a
              href={xlsxFile.url}
              download={xlsxFile.name}
              className="apple-ease inline-flex flex-1 items-center justify-center gap-1.5 rounded-full border border-black/[0.09] bg-white py-1.5 text-[11.5px] font-medium text-[#1d1d1f] hover:bg-[#f5f5f7]"
            >
              <Download className="h-3.5 w-3.5 text-[#1d7a36]" />
              下载明细表
            </a>
          )}
          {zipFile && (
            <a
              href={zipFile.url}
              download={zipFile.name}
              className="apple-ease inline-flex flex-1 items-center justify-center gap-1.5 rounded-full border border-black/[0.09] bg-white py-1.5 text-[11.5px] font-medium text-[#1d1d1f] hover:bg-[#f5f5f7]"
            >
              <Download className="h-3.5 w-3.5 text-[#0071e3]" />
              下载归档包
            </a>
          )}
        </div>
      )}
    </aside>
  );
}
