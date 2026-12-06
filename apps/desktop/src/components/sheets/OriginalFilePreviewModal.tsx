import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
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
      <div className="m-auto">
        <Card padding={4} elevation="high">
          <HStack align="center" gap={2}>
            <Loader2 className="h-4 w-4 animate-spin text-accent" />
            <Text size="sm" color="secondary">
              正在加载高清原件…
            </Text>
          </HStack>
        </Card>
      </div>
    );
  }
  if (!current) {
    return (
      <div className="m-auto">
        <Card padding={5} elevation="high">
          <Text size="sm" color="secondary">
            未找到该票据对应的本地原始文件。
          </Text>
        </Card>
      </div>
    );
  }
  if (current.kind === "image" && current.imageUrl) {
    const isFit = zoomMode === "fit";
    return (
      <div
        onDoubleClick={onToggleZoom}
        title={isFit ? "双击放大查看细节" : "双击恢复适应窗口"}
        className={`m-auto overflow-hidden rounded-xl bg-white shadow-2xl ${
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
    <div className="m-auto">
      <Card padding={6} elevation="high">
        <VStack align="center" gap={3}>
          <FileText className="h-8 w-8 text-secondary" />
          <Text size="sm" weight="semibold">
            {current.filename}
          </Text>
          <Text size="xsm" color="secondary">
            该 OFD 电子票据暂未生成图片预览，可直接下载原件查看。
          </Text>
          <Button
            variant="primary"
            size="sm"
            label="下载原始文件"
            icon={<Download className="h-3.5 w-3.5" />}
            href={current.originalUrl}
          />
        </VStack>
      </Card>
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
    <div className="no-print fixed inset-0 z-[60] flex flex-col bg-overlay backdrop-blur-xs">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-surface px-5 py-2.5">
        <div className="min-w-0">
          <HStack align="center" gap={2}>
            <span className="truncate">
              <Text size="sm" weight="semibold">
                {current ? current.vendor : "原始票据预览"}
              </Text>
            </span>
            {current && <Badge variant="success" label={`¥${current.amountYuan}`} />}
          </HStack>
          {current && (
            <div className="mt-0.5 truncate">
              <Text size="xsm" color="secondary" hasTabularNumbers>
                {current.docLabel} · {current.filename} · 业务日期 {current.serviceDate}
              </Text>
            </div>
          )}
        </div>

        <HStack wrap="wrap" align="center" gap={2}>
          {pages.length > 1 && (
            <HStack align="center" gap={1}>
              {pages.map((p, idx) => (
                <Button
                  key={p.id}
                  variant={idx === activeIdx ? "primary" : "secondary"}
                  size="sm"
                  label={`${p.docLabel}${p.totalPages > 1 ? ` ${p.pageNumber}/${p.totalPages}` : ""}`}
                  onClick={() => setActiveIdx(idx)}
                />
              ))}
            </HStack>
          )}

          <HStack align="center" gap={1}>
            <Button
              variant="secondary"
              size="sm"
              label="缩小"
              isDisabled={zoomIdx <= 0}
              icon={<ZoomOut className="h-3.5 w-3.5" />}
              onClick={() => setZoomIdx((i) => Math.max(0, i - 1))}
            />
            <Button
              variant="secondary"
              size="sm"
              label={zoomMode === "fit" ? "适应" : `${zoomMode}%`}
              icon={zoomMode === "fit" ? <Maximize2 className="h-3 w-3" /> : undefined}
              onClick={() => setZoomIdx(0)}
            />
            <Button
              variant="secondary"
              size="sm"
              label="放大"
              isDisabled={zoomIdx >= ZOOM_ORDER.length - 1}
              icon={<ZoomIn className="h-3.5 w-3.5" />}
              onClick={() => setZoomIdx((i) => Math.min(ZOOM_ORDER.length - 1, i + 1))}
            />
          </HStack>

          {current && (
            <Button
              variant="secondary"
              size="sm"
              label="下载原件"
              icon={<Download className="h-3.5 w-3.5" />}
              href={current.originalUrl}
            />
          )}

          <Button
            variant="ghost"
            size="sm"
            label="关闭"
            icon={<X className="h-4 w-4" />}
            onClick={closeOriginalPreview}
          />
        </HStack>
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
            className="fixed top-1/2 left-5 z-10 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-surface text-primary shadow-lg hover:bg-muted"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        )}

        {pages.length > 1 && activeIdx < pages.length - 1 && (
          <button
            type="button"
            onClick={() => setActiveIdx((i) => i + 1)}
            aria-label="下一页"
            className="fixed top-1/2 right-5 z-10 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-surface text-primary shadow-lg hover:bg-muted"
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
