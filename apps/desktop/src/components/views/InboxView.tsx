import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Divider } from "@astryxdesign/core/Divider";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { ArrowRightCircle, FolderInput, Inbox, PlusCircle, UploadCloud } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { subscribeCloudInvoiceDownloaded } from "../../lib/cloudDownload";
import { deleteInboxInvoices, fetchInbox, promoteInboxInvoices } from "../../lib/inboxApi";
import { UPLOAD_ACCEPT, uploadLocalFiles } from "../../lib/uploadApi";
import { useWorkbenchStore } from "../../lib/useWorkbenchStore";
import type { InvoiceRow, UploadedAttachment } from "../../types/agui";
import { fmtCents, parseCents } from "../sheets/sheetFormat";
import { InboxAgentChat } from "./InboxAgentChat";
import { InboxInvoiceRow } from "./InboxInvoiceRow";

type InboxFilter = "all" | "pending" | "duplicate" | "confirmed";

export function InboxView() {
  const {
    activeThreadId,
    setActiveNav,
    setInboxCount,
    hydrateFromBackend,
    openOriginalPreview,
    updateInvoice,
  } = useWorkbenchStore(
    useShallow((s) => ({
      activeThreadId: s.activeThreadId,
      setActiveNav: s.setActiveNav,
      setInboxCount: s.setInboxCount,
      hydrateFromBackend: s.hydrateFromBackend,
      openOriginalPreview: s.openOriginalPreview,
      updateInvoice: s.updateInvoice,
    })),
  );
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [filter, setFilter] = useState<InboxFilter>("all");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [incomingUploads, setIncomingUploads] = useState<UploadedAttachment[]>([]);
  const [dragging, setDragging] = useState(false);
  const [promoting, setPromoting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const syncInbox = useCallback(
    (list: InvoiceRow[]) => {
      setInvoices(list);
      setInboxCount(list.length);
      setSelectedIds((prev) => {
        const valid = new Set(list.map((i) => i.id));
        const next = new Set([...prev].filter((id) => valid.has(id)));
        return next;
      });
    },
    [setInboxCount],
  );

  useEffect(() => {
    void fetchInbox()
      .then((res) => syncInbox(res.invoices))
      .catch(() => undefined);
  }, [syncInbox]);

  const queueFilesForAgent = useCallback(async (files: FileList | File[]) => {
    const arr = Array.from(files);
    if (arr.length === 0) return;
    const uploaded = await uploadLocalFiles(arr);
    if (uploaded.length > 0) {
      setIncomingUploads((prev) => [...prev, ...uploaded]);
    }
  }, []);

  useEffect(() => {
    return subscribeCloudInvoiceDownloaded(({ savedPath, fileName }) => {
      setIncomingUploads((prev) => [
        ...prev,
        {
          path: savedPath,
          filename: fileName,
          isImage: false,
          url: `/api/artifacts/${savedPath}`,
        },
      ]);
    });
  }, []);

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.files;
      if (items && items.length > 0) {
        e.preventDefault();
        void queueFilesForAgent(items);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [queueFilesForAgent]);

  const visible = useMemo(() => {
    return invoices.filter((r) => {
      if (filter === "all") return true;
      if (filter === "duplicate") return r.status === "duplicate_suspected";
      if (filter === "confirmed") return r.status === "confirmed";
      return r.status === "pending" || r.status === "needs_input";
    });
  }, [invoices, filter]);

  const chosenIds = useMemo(() => {
    if (selectedIds.size > 0) return [...selectedIds];
    return visible.filter((r) => r.status !== "duplicate_suspected").map((r) => r.id);
  }, [selectedIds, visible]);

  const chosenCents = useMemo(() => {
    const set = new Set(chosenIds);
    return invoices
      .filter((i) => set.has(i.id))
      .reduce((sum, i) => sum + parseCents(i.amountYuan), 0);
  }, [invoices, chosenIds]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleDeleteIds = async (ids: string[]) => {
    if (ids.length === 0) return;
    try {
      const res = await deleteInboxInvoices(ids);
      syncInbox(res.inboxInvoices);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "删除票据失败");
    }
  };

  const handleImportSingle = (id: string) => {
    if (!activeThreadId) return;
    void promoteInboxInvoices({ invoiceIds: [id], targetThreadId: activeThreadId }).then((res) => {
      syncInbox(res.inboxInvoices);
      return hydrateFromBackend();
    });
  };

  const handleMarkReady = (id: string) => {
    void updateInvoice({ id, status: "confirmed" }).then(() =>
      fetchInbox().then((res) => syncInbox(res.invoices)),
    );
  };

  const handlePromote = async (intoCurrentBatch: boolean) => {
    if (chosenIds.length === 0 || promoting) return;
    setPromoting(true);
    setNotice(null);
    try {
      const res = await promoteInboxInvoices({
        invoiceIds: chosenIds,
        ...(intoCurrentBatch && activeThreadId ? { targetThreadId: activeThreadId } : {}),
      });
      syncInbox(res.inboxInvoices);
      setSelectedIds(new Set());
      await hydrateFromBackend();
      setActiveNav("workbench");
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "转入报销批次失败");
    } finally {
      setPromoting(false);
    }
  };

  return (
    <div
      className="relative grid h-full grid-cols-[56fr_44fr] gap-3 overflow-hidden"
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        if (e.dataTransfer.files?.length) {
          void queueFilesForAgent(e.dataTransfer.files);
        }
      }}
    >
      {dragging && (
        <div className="pointer-events-none absolute inset-0 z-30 flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-accent bg-accent-muted/85 backdrop-blur-xs">
          <UploadCloud className="h-9 w-9 text-accent" />
          <div className="mt-2 text-[14px] font-semibold text-primary">
            松手即可存入待报销票夹，助手将自动解析与配对
          </div>
        </div>
      )}

      <Card padding={0} height="100%" elevation="low">
        <VStack height="100%" style={{ overflow: "hidden" }}>
          <HStack hAlign="between" vAlign="center" paddingInline={4} paddingBlock={3}>
            <HStack vAlign="center" gap={2}>
              <Inbox size={16} className="text-accent" />
              <Text type="label" weight="semibold">
                待报销票夹
              </Text>
              <Badge variant="neutral" label={`共 ${invoices.length} 份`} />
            </HStack>
            <div>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept={UPLOAD_ACCEPT}
                onChange={(e) => {
                  if (e.target.files) void queueFilesForAgent(e.target.files);
                  if (fileInputRef.current) fileInputRef.current.value = "";
                }}
                className="hidden"
              />
              <Button
                size="sm"
                variant="primary"
                icon={<FolderInput size={14} />}
                label="存入票据 / 截图"
                onClick={() => fileInputRef.current?.click()}
              />
            </div>
          </HStack>

          <Divider />

          <div className="px-4 py-2">
            <SegmentedControl
              label="票夹筛选"
              size="sm"
              layout="fill"
              value={filter}
              onChange={(val) => setFilter(val as InboxFilter)}
            >
              <SegmentedControlItem value="all" label="全部" />
              <SegmentedControlItem value="pending" label="待完善" />
              <SegmentedControlItem value="duplicate" label="疑似重复" />
              <SegmentedControlItem value="confirmed" label="已就绪" />
            </SegmentedControl>
          </div>

          <Divider />

          <div className="flex-1 space-y-2 overflow-y-auto p-3">
            {notice && (
              <div className="rounded-lg border border-border bg-muted px-3 py-2 text-[12px] text-secondary">
                {notice}
              </div>
            )}
            {visible.length === 0 ? (
              <EmptyState
                isCompact
                title="待报销票夹还是空的"
                description="随时拖入发票 PDF/OFD、付款截图，或直接按 Ctrl/Cmd+V 粘贴，月底再一键发起报销批次。"
              />
            ) : (
              visible.map((row) => (
                <InboxInvoiceRow
                  key={row.id}
                  row={row}
                  checked={selectedIds.has(row.id)}
                  canImportCurrent={Boolean(activeThreadId)}
                  onToggleSelect={toggleSelect}
                  onPreview={openOriginalPreview}
                  onImportCurrent={handleImportSingle}
                  onMarkReady={handleMarkReady}
                  onDelete={(id) => void handleDeleteIds([id])}
                />
              ))
            )}
          </div>

          <Divider />

          <div className="flex flex-wrap items-center justify-between gap-2 bg-muted/40 px-4 py-3">
            <div>
              <div className="text-[11px] text-secondary">
                {selectedIds.size > 0
                  ? `已选 ${chosenIds.length} 份`
                  : `默认就绪 ${chosenIds.length} 份`}
              </div>
              <div className="tabular-nums text-[15px] font-bold text-primary">
                ¥{fmtCents(chosenCents)}
              </div>
            </div>
            <HStack gap={2}>
              {activeThreadId && (
                <Button
                  size="sm"
                  variant="secondary"
                  isDisabled={chosenIds.length === 0 || promoting}
                  icon={<ArrowRightCircle size={14} />}
                  label="导入当前批次"
                  onClick={() => void handlePromote(true)}
                />
              )}
              <Button
                size="sm"
                variant="primary"
                isLoading={promoting}
                isDisabled={chosenIds.length === 0}
                icon={<PlusCircle size={14} />}
                label="发起新报销批次"
                onClick={() => void handlePromote(false)}
              />
            </HStack>
          </div>
        </VStack>
      </Card>

      <InboxAgentChat
        invoices={invoices}
        onInboxUpdated={syncInbox}
        incomingUploads={incomingUploads}
        onClearIncoming={() => setIncomingUploads([])}
      />
    </div>
  );
}
