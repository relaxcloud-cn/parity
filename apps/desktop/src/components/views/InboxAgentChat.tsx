import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Divider } from "@astryxdesign/core/Divider";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Text } from "@astryxdesign/core/Text";
import { RotateCcw, Sparkles } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getActiveCloudDownloadSession, markCloudDownloadCompleted } from "../../lib/cloudDownload";
import { streamInboxChat } from "../../lib/inboxApi";
import { groupTimelineItems } from "../../lib/toolDisplay";
import { UPLOAD_ACCEPT, uploadLocalFiles } from "../../lib/uploadApi";
import { useWorkbenchStore } from "../../lib/useWorkbenchStore";
import { finishAssistantMessage, reduceAgUiEvent } from "../../lib/workbenchReducers";
import type { AgUiEvent, InvoiceRow, TimelineItem, UploadedAttachment } from "../../types/agui";
import { AssistantMessageRow } from "../AssistantMessageRow";
import { ChatComposer } from "../ChatComposer";
import { TurnActivityBlock } from "../TurnActivityBlock";
import { UserMessageBubble } from "../UserMessageBubble";
import {
  PendingCloudDownloadsBar,
  appendInboxError,
  buildUserTimelineItem,
  toChatHistory,
} from "./InboxChatParts";
import {
  type InboxQuickAction,
  InboxQuickActionsPanel,
  buildInboxQuickActions,
} from "./InboxQuickActions";

interface Props {
  invoices: InvoiceRow[];
  onInboxUpdated: (invoices: InvoiceRow[]) => void;
  incomingUploads: UploadedAttachment[];
  onClearIncoming: () => void;
}

const ZERO_USAGE = { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 };

export function InboxAgentChat({
  invoices,
  onInboxUpdated,
  incomingUploads,
  onClearIncoming,
}: Props) {
  const desktopStatus = useWorkbenchStore((s) => s.desktopStatus);
  const setActiveNav = useWorkbenchStore((s) => s.setActiveNav);
  const openOriginalPreview = useWorkbenchStore((s) => s.openOriginalPreview);
  const hasMail = Boolean(desktopStatus?.hasMailSource || desktopStatus?.hasFeishuMail);

  const [timeline, setTimeline] = useState<TimelineItem[]>([]);
  const [attachments, setAttachments] = useState<UploadedAttachment[]>([]);
  const [running, setRunning] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [uploadMode, setUploadMode] = useState<"attach" | "auto_ingest" | "auto_proof">("attach");

  const fileRef = useRef<HTMLInputElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const timelineRef = useRef<TimelineItem[]>(timeline);
  timelineRef.current = timeline;

  const quickActions = useMemo(
    () => buildInboxQuickActions(invoices, hasMail),
    [invoices, hasMail],
  );
  const pendingCloudRows = useMemo(
    () =>
      invoices.filter(
        (r) => Boolean(r.sourceUrl) && (r.amountYuan === "0.00" || r.hasOriginalFile === false),
      ),
    [invoices],
  );

  const applyEvent = useCallback(
    (ev: AgUiEvent) => {
      if (ev.type === "STATE_SNAPSHOT" && Array.isArray(ev.snapshot.inboxInvoices)) {
        onInboxUpdated(ev.snapshot.inboxInvoices as InvoiceRow[]);
        return;
      }
      setTimeline((prev) => {
        const patch = reduceAgUiEvent(
          {
            running: true,
            liveTurnTokens: 0,
            sessionUsage: ZERO_USAGE,
            timeline: prev,
            selectedInvoiceId: null,
          },
          ev,
        );
        return Array.isArray(patch.timeline) ? (patch.timeline as TimelineItem[]) : prev;
      });
    },
    [onInboxUpdated],
  );

  const sendTurn = useCallback(
    async (text: string, files: UploadedAttachment[] = []) => {
      if ((!text.trim() && files.length === 0) || running) return;
      const nextTimeline = [...timelineRef.current, buildUserTimelineItem(text, files)];
      setTimeline(nextTimeline);
      setAttachments([]);
      setRunning(true);

      const controller = new AbortController();
      abortRef.current = controller;
      try {
        await streamInboxChat(toChatHistory(nextTimeline), files, applyEvent, controller.signal);
      } catch (err) {
        if (!controller.signal.aborted) {
          setTimeline((prev) => appendInboxError(prev, err));
        }
      } finally {
        abortRef.current = null;
        setRunning(false);
        setTimeline((prev) => finishAssistantMessage(prev));
      }
    },
    [applyEvent, running],
  );

  const handleAbort = useCallback(async () => {
    abortRef.current?.abort();
  }, []);

  useEffect(() => {
    if (incomingUploads.length > 0 && !running) {
      const batch = [...incomingUploads];
      onClearIncoming();
      const activeCloud = getActiveCloudDownloadSession();
      const hasDoc = batch.some((f) => !f.isImage);
      if (activeCloud && activeCloud.status === "open" && hasDoc) {
        markCloudDownloadCompleted({
          invoiceId: activeCloud.invoiceId,
          savedPath: batch[0]?.path ?? "",
          fileName: batch[0]?.filename ?? "发票原件",
        });
        void sendTurn(
          `刚刚拖入的是待补传云端发票的原件，请解析并直接更新合并到原记录（ID: ${activeCloud.invoiceId}），不要新建重复记录，完成后执行防重核验。`,
          batch,
        );
        return;
      }
      void sendTurn("请解析刚刚放入票夹的文件或截图，自动配对行程单/付款截图并防重入夹", batch);
    }
  }, [incomingUploads, running, onClearIncoming, sendTurn]);

  const grouped = useMemo(() => groupTimelineItems(timeline), [timeline]);
  const hasActiveStream = timeline.some((item) => item.kind === "assistant" && item.streaming);
  const lastEntry = grouped[grouped.length - 1];
  const trailingActivityActive = running && !hasActiveStream && lastEntry?.kind === "activity";
  const lastTextLen = timeline.reduce(
    (sum, item) => sum + (item.kind === "assistant" || item.kind === "user" ? item.text.length : 0),
    0,
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll smoothly as stream length grows
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [timeline.length, lastTextLen, running]);

  const handleAddFiles = async (files: File[] | FileList) => {
    setUploading(true);
    try {
      const uploaded = await uploadLocalFiles(files);
      if (uploaded.length > 0) setAttachments((prev) => [...prev, ...uploaded]);
    } finally {
      setUploading(false);
    }
  };

  const handleQuickUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const mode = uploadMode;
    setUploadMode("attach");
    setUploading(true);
    try {
      const uploaded = await uploadLocalFiles(files);
      if (fileRef.current) fileRef.current.value = "";
      if (uploaded.length === 0) return;
      if (mode === "auto_ingest") {
        void sendTurn("请解析刚刚上传的票据或截图，完成防重核验并整理存入待报销票夹", uploaded);
      } else if (mode === "auto_proof") {
        void sendTurn(
          "请把刚刚上传的付款截图或行程单自动匹配并挂到票夹中对应的原票据上，不要新建重复票据",
          uploaded,
        );
      } else {
        setAttachments((prev) => [...prev, ...uploaded]);
      }
    } finally {
      setUploading(false);
    }
  };

  const handleQuickAction = (act: InboxQuickAction) => {
    if (act.kind === "prompt" && act.prompt) {
      void sendTurn(act.prompt, attachments);
    } else if (act.kind === "upload") {
      setUploadMode("auto_ingest");
      fileRef.current?.click();
    } else if (act.kind === "upload_proof") {
      setUploadMode("auto_proof");
      fileRef.current?.click();
    }
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const isFresh = timeline.length === 0;

  return (
    <Card padding={0} height="100%" elevation="low">
      <VStack height="100%" style={{ overflow: "hidden" }}>
        <HStack hAlign="between" vAlign="center" paddingInline={4} paddingBlock={3}>
          <HStack vAlign="center" gap={2}>
            <Sparkles size={15} className="text-accent" />
            <Text type="label" weight="semibold">
              票夹整理助手
            </Text>
          </HStack>
          <HStack vAlign="center" gap={2}>
            {running && (
              <HStack align="center" gap={1.5}>
                <StatusDot variant="accent" label="实时整理中" isPulsing />
                <Text size="xsm" color="accent">
                  实时整理中…
                </Text>
              </HStack>
            )}
            {!isFresh ? (
              <Button
                variant="ghost"
                size="sm"
                isDisabled={running}
                label="清空会话"
                icon={<RotateCcw size={12} />}
                onClick={() => setTimeline([])}
              />
            ) : (
              <Text type="supporting" color="secondary">
                常驻收票管家
              </Text>
            )}
          </HStack>
        </HStack>
        <Divider />

        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
          {isFresh && (
            <VStack gap={3}>
              <Text type="supporting" color="secondary">
                把发票 PDF/OFD、付款截图、开票二维码或发票链接直接拖进页面或 Ctrl+V
                粘贴即可。也可以直接点下方快捷操作让我帮你收票、配对和核查：
              </Text>
              <InboxQuickActionsPanel
                actions={quickActions}
                compact={false}
                disabled={running}
                onTrigger={handleQuickAction}
              />
            </VStack>
          )}

          {grouped.map((entry, idx) => {
            if (entry.kind === "activity") {
              return (
                <TurnActivityBlock
                  key={entry.id}
                  tools={entry.tools}
                  thoughts={entry.thoughts}
                  active={trailingActivityActive && idx === grouped.length - 1}
                />
              );
            }
            const { item } = entry;
            if (item.kind === "user") {
              return (
                <UserMessageBubble
                  key={item.id}
                  text={item.text}
                  {...(item.attachments ? { attachments: item.attachments } : {})}
                  onInspectInvoice={(id) => openOriginalPreview(id)}
                />
              );
            }
            if (item.kind === "assistant") {
              return (
                <AssistantMessageRow
                  key={item.id}
                  label="票夹整理助手"
                  text={item.text}
                  streaming={item.streaming}
                  copied={copiedId === item.id}
                  onCopy={() => void handleCopy(item.id, item.text)}
                />
              );
            }
            return null;
          })}

          {running && !hasActiveStream && !trailingActivityActive && (
            <TurnActivityBlock tools={[]} active />
          )}

          <div ref={bottomRef} />
        </div>

        {!isFresh && (
          <InboxQuickActionsPanel
            actions={quickActions}
            compact
            disabled={running}
            onTrigger={handleQuickAction}
          />
        )}

        <PendingCloudDownloadsBar rows={pendingCloudRows} />

        <input
          ref={fileRef}
          type="file"
          multiple
          accept={UPLOAD_ACCEPT}
          onChange={(e) => void handleQuickUpload(e.target.files)}
          className="hidden"
        />

        <ChatComposer
          running={running}
          uploading={uploading}
          invoices={invoices}
          pendingAttachments={attachments}
          visionUnsupported={desktopStatus?.visionSupport === "unsupported"}
          llmModel={desktopStatus?.llmModel ?? ""}
          sessionUsage={ZERO_USAGE}
          liveTurnTokens={0}
          contextTokens={0}
          contextWindowTokens={0}
          onAddFiles={handleAddFiles}
          onRemoveAttachment={(path) =>
            setAttachments((prev) => prev.filter((a) => a.path !== path))
          }
          onClearAttachments={() => setAttachments([])}
          onInspectInvoice={(id) => openOriginalPreview(id)}
          onSubmitPrompt={(prompt, files) => sendTurn(prompt, files ?? [])}
          onSteer={async () => {}}
          onAbort={handleAbort}
          onLocalAction={() => {}}
          onOpenUsage={() => setActiveNav("usage")}
        />
      </VStack>
    </Card>
  );
}
