import { Card } from "@astryxdesign/core/Card";
import { Divider } from "@astryxdesign/core/Divider";
import { VStack } from "@astryxdesign/core/Stack";
import { UploadCloud } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { subscribeCloudInvoiceDownloaded } from "../../lib/cloudDownload";
import { deleteInboxInvoices, fetchInbox, promoteInboxInvoices } from "../../lib/inboxApi";
import { uploadLocalFiles } from "../../lib/uploadApi";
import { useInboxIngestStore } from "../../lib/useInboxIngestStore";
import { useWorkbenchStore } from "../../lib/useWorkbenchStore";
import type { InvoiceRole, InvoiceRow, InvoiceStatus, UploadedAttachment } from "../../types/agui";
import { parseCents } from "../sheets/sheetFormat";
import { InboxActivityCard } from "./InboxActivityCard";
import { PendingCloudDownloadsBar } from "./InboxChatParts";
import { InboxDuplicatesSection, InboxFooterBar } from "./InboxFooterSection";
import {
  InboxEmptyDropZone,
  InboxNoteBar,
  InboxRoleEmptyState,
  InboxRoleFilterBar,
  InboxTopHeader,
} from "./InboxHeaderBars";
import { InboxInvoiceRow, type InboxRowEditPatch, isInboxDuplicate } from "./InboxInvoiceRow";

const ROLE_UNIT_LABEL: Record<InvoiceRole, string> = {
  normal: "份正常发票",
  substitute: "份替票",
  uninvoiced_expense: "笔待补票",
};

export function InboxView() {
  const {
    activeThreadId,
    sessions,
    desktopStatus,
    setActiveNav,
    setInboxCount,
    hydrateFromBackend,
    openOriginalPreview,
    updateInvoice,
  } = useWorkbenchStore(
    useShallow((s) => ({
      activeThreadId: s.activeThreadId,
      sessions: s.sessions,
      desktopStatus: s.desktopStatus,
      setActiveNav: s.setActiveNav,
      setInboxCount: s.setInboxCount,
      hydrateFromBackend: s.hydrateFromBackend,
      openOriginalPreview: s.openOriginalPreview,
      updateInvoice: s.updateInvoice,
    })),
  );
  const { running, recentIds, latestInvoices, ingestFiles, runQuickCommand, syncMail, auditInbox } =
    useInboxIngestStore(
      useShallow((s) => ({
        running: s.running,
        recentIds: s.recentIds,
        latestInvoices: s.latestInvoices,
        ingestFiles: s.ingestFiles,
        runQuickCommand: s.runQuickCommand,
        syncMail: s.syncMail,
        auditInbox: s.auditInbox,
      })),
    );

  const [invoices, setInvoices] = useState<InvoiceRow[]>(() => latestInvoices ?? []);
  const [roleFilter, setRoleFilter] = useState<InvoiceRole>("normal");
  const [showDuplicates, setShowDuplicates] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [dragging, setDragging] = useState(false);
  const [promoting, setPromoting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [pendingFiles, setPendingFiles] = useState<UploadedAttachment[]>([]);
  const [noteInput, setNoteInput] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const noteInputRef = useRef<HTMLInputElement | null>(null);

  const hasMail = Boolean(desktopStatus?.hasMailSource || desktopStatus?.hasFeishuMail);
  const activeBatchTitle = useMemo(
    () => sessions.find((s) => s.threadId === activeThreadId)?.title ?? null,
    [sessions, activeThreadId],
  );

  const syncInbox = useCallback(
    (list: InvoiceRow[]) => {
      setInvoices(list);
      setInboxCount(list.filter((i) => !isInboxDuplicate(i)).length);
      setSelectedIds((prev) => {
        const valid = new Set(list.filter((i) => !isInboxDuplicate(i)).map((i) => i.id));
        return new Set([...prev].filter((id) => valid.has(id)));
      });
    },
    [setInboxCount],
  );

  useEffect(() => {
    if (latestInvoices) syncInbox(latestInvoices);
  }, [latestInvoices, syncInbox]);

  useEffect(() => {
    void fetchInbox()
      .then((res) => syncInbox(res.invoices))
      .catch(() => undefined);
  }, [syncInbox]);

  const stageFiles = useCallback(async (files: FileList | File[]) => {
    const arr = Array.from(files);
    if (arr.length === 0) return;
    setUploading(true);
    try {
      const uploaded = await uploadLocalFiles(arr);
      if (uploaded.length > 0) {
        setPendingFiles((prev) => [...prev, ...uploaded]);
        setTimeout(() => noteInputRef.current?.focus(), 0);
      }
    } finally {
      setUploading(false);
    }
  }, []);

  const handleSubmitNote = () => {
    if (uploading) return;
    const text = noteInput.trim();
    const batch = [...pendingFiles];
    if (batch.length === 0 && !text) return;
    setNoteInput("");
    setPendingFiles([]);
    if (batch.length > 0) {
      void ingestFiles(batch, text || undefined);
    } else {
      void runQuickCommand(text);
    }
  };

  useEffect(() => {
    return subscribeCloudInvoiceDownloaded(({ savedPath, fileName }) => {
      void ingestFiles([
        { path: savedPath, filename: fileName, isImage: false, url: `/api/artifacts/${savedPath}` },
      ]);
    });
  }, [ingestFiles]);

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.files;
      if (items && items.length > 0) {
        e.preventDefault();
        void stageFiles(items);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [stageFiles]);

  const activeInvoices = useMemo(() => invoices.filter((r) => !isInboxDuplicate(r)), [invoices]);
  const duplicateInvoices = useMemo(() => invoices.filter(isInboxDuplicate), [invoices]);

  const roleCounts = useMemo(
    () => ({
      normal: activeInvoices.filter((r) => (r.role ?? "normal") === "normal").length,
      substitute: activeInvoices.filter((r) => r.role === "substitute").length,
      uninvoiced_expense: activeInvoices.filter((r) => r.role === "uninvoiced_expense").length,
    }),
    [activeInvoices],
  );

  const visible = useMemo(
    () => activeInvoices.filter((r) => (r.role ?? "normal") === roleFilter),
    [activeInvoices, roleFilter],
  );

  const pendingCloudRows = useMemo(
    () =>
      activeInvoices.filter(
        (r) => Boolean(r.sourceUrl) && (r.amountYuan === "0.00" || r.hasOriginalFile === false),
      ),
    [activeInvoices],
  );

  const chosenIds = useMemo(
    () => (selectedIds.size > 0 ? [...selectedIds] : visible.map((r) => r.id)),
    [selectedIds, visible],
  );

  const chosenCents = useMemo(() => {
    const set = new Set(chosenIds);
    return activeInvoices
      .filter((i) => set.has(i.id))
      .reduce((sum, i) => sum + parseCents(i.amountYuan), 0);
  }, [activeInvoices, chosenIds]);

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
      setNotice(err instanceof Error ? err.message : "移出票据失败");
    }
  };

  const promoteSingle = async (id: string, intoCurrentBatch: boolean) => {
    setPromoting(true);
    try {
      const res = await promoteInboxInvoices({
        invoiceIds: [id],
        ...(intoCurrentBatch && activeThreadId ? { targetThreadId: activeThreadId } : {}),
      });
      syncInbox(res.inboxInvoices);
      await hydrateFromBackend();
      if (!intoCurrentBatch) setActiveNav("workbench");
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "转入报销批次失败");
    } finally {
      setPromoting(false);
    }
  };

  const handleChangeRole = (id: string, role: InvoiceRole) => {
    void updateInvoice({ id, role }).then(() =>
      fetchInbox().then((res) => syncInbox(res.invoices)),
    );
  };

  const handleChangeStatus = (id: string, status: InvoiceStatus) => {
    void updateInvoice({ id, status }).then(() =>
      fetchInbox().then((res) => syncInbox(res.invoices)),
    );
  };

  const handleSaveRowEdit = async (patch: InboxRowEditPatch) => {
    await updateInvoice(patch);
    const res = await fetchInbox();
    syncInbox(res.invoices);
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

  const renderRow = (row: InvoiceRow, isDuplicateRow: boolean) => (
    <InboxInvoiceRow
      key={row.id}
      row={row}
      checked={!isDuplicateRow && selectedIds.has(row.id)}
      isNew={!isDuplicateRow && recentIds.includes(row.id)}
      activeBatchTitle={activeBatchTitle}
      onToggleSelect={toggleSelect}
      onPreview={openOriginalPreview}
      onImportToBatch={(id) => void promoteSingle(id, true)}
      onCreateBatchWithSingle={(id) => void promoteSingle(id, false)}
      onChangeRole={handleChangeRole}
      onChangeStatus={handleChangeStatus}
      onSaveEdit={handleSaveRowEdit}
      onDelete={(id) => void handleDeleteIds([id])}
    />
  );

  return (
    <div
      className="relative mx-auto flex h-full w-full max-w-[1040px] flex-col overflow-hidden"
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
        if (e.dataTransfer.files?.length) void stageFiles(e.dataTransfer.files);
      }}
    >
      {dragging && (
        <div className="pointer-events-none absolute inset-0 z-30 flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-accent bg-accent-muted/85 backdrop-blur-xs">
          <UploadCloud className="h-9 w-9 text-accent" />
          <div className="mt-2 text-[14px] font-semibold text-primary">松手暂存票据</div>
        </div>
      )}

      <Card padding={0} height="100%" elevation="low">
        <VStack height="100%" style={{ overflow: "hidden" }}>
          <InboxTopHeader
            activeCount={activeInvoices.length}
            totalCount={invoices.length}
            hasMail={hasMail}
            running={running}
            fileInputRef={fileInputRef}
            onSyncMail={() => void syncMail()}
            onAuditInbox={() => void auditInbox()}
            onFilesSelected={(files) => void stageFiles(files)}
          />

          <Divider />

          <InboxRoleFilterBar
            value={roleFilter}
            counts={roleCounts}
            onChange={(next) => {
              setRoleFilter(next);
              setSelectedIds(new Set());
            }}
          />

          <InboxNoteBar
            value={noteInput}
            pendingFiles={pendingFiles}
            uploading={uploading}
            running={running}
            inputRef={noteInputRef}
            onChange={setNoteInput}
            onRemoveFile={(path) => setPendingFiles((prev) => prev.filter((f) => f.path !== path))}
            onSubmit={handleSubmitNote}
          />

          <InboxActivityCard />
          <PendingCloudDownloadsBar rows={pendingCloudRows} />

          <Divider />

          <div className="flex-1 space-y-2 overflow-y-auto p-3">
            {notice && (
              <div className="rounded-lg border border-border bg-muted px-3 py-2 text-[12px] text-secondary">
                {notice}
              </div>
            )}
            {visible.length === 0 && (roleFilter !== "normal" || duplicateInvoices.length === 0) ? (
              invoices.length === 0 ? (
                <InboxEmptyDropZone
                  hasMail={hasMail}
                  disabled={running}
                  onPickFiles={() => fileInputRef.current?.click()}
                  onSyncMail={() => void syncMail()}
                />
              ) : (
                <InboxRoleEmptyState role={roleFilter} />
              )
            ) : (
              visible.map((row) => renderRow(row, false))
            )}

            {roleFilter === "normal" && (
              <InboxDuplicatesSection
                rows={duplicateInvoices}
                expanded={showDuplicates}
                onToggle={() => setShowDuplicates((v) => !v)}
                renderRow={(row) => renderRow(row, true)}
              />
            )}
          </div>

          <Divider />

          <InboxFooterBar
            selectedCount={selectedIds.size}
            chosenCount={chosenIds.length}
            chosenCents={chosenCents}
            unitLabel={ROLE_UNIT_LABEL[roleFilter]}
            activeBatchTitle={activeThreadId ? activeBatchTitle : null}
            promoting={promoting}
            onImportCurrent={() => void handlePromote(true)}
            onCreateNewBatch={() => void handlePromote(false)}
          />
        </VStack>
      </Card>
    </div>
  );
}
