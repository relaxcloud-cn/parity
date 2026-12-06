import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Loader2,
  Maximize2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { type PrintAttachmentPage, fetchInvoicePrintPages } from "../../lib/agentBridge";
import { useWorkbenchStore } from "../../lib/useWorkbenchStore";

type ZoomMode = "fit" | 100 | 125 | 150 | 200;
const ZOOM_ORDER: ZoomMode[] = ["fit", 100, 125, 150, 200];

function PreviewCanvas({
  loading,
  current,
  zoomMode,
  onToggleZoom,
}: {
  loading: boolean;
  current: PrintAttachmentPage | undefined;
  zoomMode: ZoomMode;
  onToggleZoom: () => void;
}) {
  if (loading) {
    return (
      <div className="m-auto flex items-center gap-2.5 rounded-2xl bg-white/95 px-6 py-4 text-[13px] text-[#424245] shadow-lg">
        <Loader2 className="h-4 w-4 animate-spin text-[#0071e3]" />
        正在加载高清原件…
      </div>
    );
  }
  if (!current) {
    return (
      <div className="m-auto rounded-2xl bg-white/95 px-8 py-6 text-center text-[13px] text-[#6e6e73] shadow-lg">
        未找到该票据对应的本地原始文件。
      </div>
    );
  }
  if (current.kind === "image" && current.imageUrl) {
    const isFit = zoomMode === "fit";
    return (
      <div
        onDoubleClick={onToggleZoom}
        title={isFit ? "双击放大查看细节" : "双击恢复适应窗口"}
        className={`m-auto overflow-hidden rounded-xl bg-white shadow-[0_18px_50px_rgba(0,0,0,0.32)] ${
          isFit ? "cursor-zoom-in" : "cursor-zoom-out"
        }`}
        style={isFit ? undefined : { width: `${Math.round(7.8 * zoomMode)}px` }}
      >
        <img
          src={current.imageUrl}
          alt={`${current.docLabel} - ${current.filename}`}
          className={
            isFit
              ? "block max-h-[calc(100vh-116px)] max-w-[min(88vw,960px)] w-auto select-none object-contain"
              : "block h-auto w-full select-none"
          }
        />
      </div>
    );
  }
  return (
    <div className="m-auto flex flex-col items-center gap-3 rounded-2xl bg-white px-8 py-7 text-center shadow-xl">
      <FileText className="h-8 w-8 text-[#6e6e73]" />
      <div className="text-[14px] font-semibold text-[#1d1d1f]">{current.filename}</div>
      <div className="text-[12px] text-[#6e6e73]">
        该 OFD 电子票据暂未生成图片预览，可直接下载原件查看。
      </div>
      <a
        href={current.originalUrl}
        download={current.filename}
        className="apple-ease inline-flex items-center gap-1.5 rounded-full bg-[#0071e3] px-4 py-1.5 text-[12px] font-medium text-white hover:bg-[#0077ed]"
      >
        <Download className="h-3.5 w-3.5" />
        下载原始文件
      </a>
    </div>
  );
}

export function OriginalFilePreviewModal() {
  const { previewOriginalInvoiceIds, closeOriginalPreview } = useWorkbenchStore(
    useShallow((s) => ({
      previewOriginalInvoiceIds: s.previewOriginalInvoiceIds,
      closeOriginalPreview: s.closeOriginalPreview,
    })),
  );
  const [pages, setPages] = useState<PrintAttachmentPage[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const [zoomIdx, setZoomIdx] = useState(0);
  const idsKey = previewOriginalInvoiceIds.join(",");

  useEffect(() => {
    const ids = idsKey ? idsKey.split(",") : [];
    if (ids.length === 0) {
      setPages([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setActiveIdx(0);
    setZoomIdx(0);
    void fetchInvoicePrintPages(ids).then((list) => {
      if (cancelled) return;
      setPages(list);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [idsKey]);

  useEffect(() => {
    if (!idsKey) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeOriginalPreview();
      if (e.key === "ArrowLeft") setActiveIdx((i) => Math.max(0, i - 1));
      if (e.key === "ArrowRight") setActiveIdx((i) => Math.min(pages.length - 1, i + 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [idsKey, pages.length, closeOriginalPreview]);

  if (!idsKey) return null;

  const current = pages[activeIdx];
  const zoomMode = ZOOM_ORDER[zoomIdx] ?? "fit";

  return (
    <div className="no-print fixed inset-0 z-[60] flex flex-col bg-black/60 backdrop-blur-[5px]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-black/[0.08] bg-white/95 px-5 py-2.5 shadow-xs">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="truncate text-[13.5px] font-semibold text-[#1d1d1f]">
              {current ? current.vendor : "原始票据预览"}
            </span>
            {current && (
              <span className="apple-num shrink-0 rounded-full bg-[#34c759]/12 px-2 py-0.5 text-[11.5px] font-semibold text-[#1d7a36]">
                ¥{current.amountYuan}
              </span>
            )}
          </div>
          {current && (
            <div className="apple-num mt-0.5 truncate text-[11px] text-[#86868b]">
              {current.docLabel} · {current.filename} · 业务日期 {current.serviceDate}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {pages.length > 1 && (
            <div className="flex items-center gap-1 rounded-full bg-black/[0.05] p-0.5 text-[11px]">
              {pages.map((p, idx) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setActiveIdx(idx)}
                  className={`apple-ease rounded-full px-2.5 py-1 font-medium ${
                    idx === activeIdx
                      ? "bg-white text-[#1d1d1f] shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
                      : "text-[#6e6e73] hover:text-[#1d1d1f]"
                  }`}
                >
                  {p.docLabel}
                  {p.totalPages > 1 ? ` ${p.pageNumber}/${p.totalPages}` : ""}
                </button>
              ))}
            </div>
          )}

          <div className="flex items-center gap-0.5 rounded-full border border-black/[0.08] bg-white px-1.5 py-0.5 text-[11px] text-[#424245]">
            <button
              type="button"
              disabled={zoomIdx <= 0}
              onClick={() => setZoomIdx((i) => Math.max(0, i - 1))}
              title="缩小"
              className="rounded-full p-1 hover:bg-black/[0.05] disabled:opacity-30"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoomIdx(0)}
              title="恢复适应窗口"
              className="apple-num inline-flex min-w-[48px] items-center justify-center gap-1 font-medium"
            >
              {zoomMode === "fit" ? (
                <>
                  <Maximize2 className="h-3 w-3 text-[#6e6e73]" />
                  适应
                </>
              ) : (
                `${zoomMode}%`
              )}
            </button>
            <button
              type="button"
              disabled={zoomIdx >= ZOOM_ORDER.length - 1}
              onClick={() => setZoomIdx((i) => Math.min(ZOOM_ORDER.length - 1, i + 1))}
              title="放大"
              className="rounded-full p-1 hover:bg-black/[0.05] disabled:opacity-30"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>

          {current && (
            <a
              href={current.originalUrl}
              download={current.filename}
              className="apple-ease inline-flex items-center gap-1.5 rounded-full border border-black/[0.08] bg-white px-3 py-1.5 text-[11.5px] font-medium text-[#1d1d1f] hover:bg-[#f5f5f7]"
            >
              <Download className="h-3.5 w-3.5 text-[#0071e3]" />
              下载原件
            </a>
          )}

          <button
            type="button"
            onClick={closeOriginalPreview}
            title="关闭预览 (Esc)"
            className="apple-ease flex h-8 w-8 items-center justify-center rounded-full text-[#6e6e73] hover:bg-black/[0.06] hover:text-[#1d1d1f]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div
        className="relative flex flex-1 overflow-auto p-6"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) closeOriginalPreview();
        }}
      >
        {pages.length > 1 && activeIdx > 0 && (
          <button
            type="button"
            onClick={() => setActiveIdx((i) => i - 1)}
            aria-label="上一页"
            className="apple-ease fixed top-1/2 left-5 z-10 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-[#1d1d1f] shadow-lg hover:bg-white"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        )}

        {pages.length > 1 && activeIdx < pages.length - 1 && (
          <button
            type="button"
            onClick={() => setActiveIdx((i) => i + 1)}
            aria-label="下一页"
            className="apple-ease fixed top-1/2 right-5 z-10 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-[#1d1d1f] shadow-lg hover:bg-white"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        )}

        <PreviewCanvas
          loading={loading}
          current={current}
          zoomMode={zoomMode}
          onToggleZoom={() => setZoomIdx((i) => (i === 0 ? 3 : 0))}
        />
      </div>
    </div>
  );
}
