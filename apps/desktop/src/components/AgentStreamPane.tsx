import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Text } from "@astryxdesign/core/Text";
import { Check, Copy, Plus, Sparkles, Upload } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import {
  type SlashLocalAction,
  compactActiveSession,
  exportBatchInvoicesCsv,
} from "../lib/slashCommands";
import { groupTimelineItems } from "../lib/toolDisplay";
import { uploadLocalFiles } from "../lib/uploadApi";
import { useWorkbenchStore } from "../lib/useWorkbenchStore";
import type { UploadedAttachment } from "../types/agui";
import { CardRenderer } from "./CardRenderer";
import { ChatComposer } from "./ChatComposer";
import { MarkdownContent } from "./MarkdownContent";
import { NextStepBar } from "./NextStepBar";
import { TurnActivityBlock } from "./TurnActivityBlock";
import { UserMessageBubble } from "./UserMessageBubble";

const QUICK_PROMPTS = [
  "核验已导入的本地发票或海外收据，完成归类并生成贴票单",
  "同步近 30 日企业邮箱发票并执行重复报销核验（可选）",
  "同步飞书历史报销审批并初始化分类规则",
];

function AssistantMessageRow({
  text,
  streaming,
  copied,
  onCopy,
}: {
  text: string;
  streaming?: boolean | undefined;
  copied: boolean;
  onCopy: () => void;
}) {
  return (
    <article className="group space-y-1.5">
      <HStack justify="between" align="center">
        <HStack align="center" gap={1.5}>
          <Sparkles className="h-3 w-3 text-accent" />
          <Text size="xsm" color="secondary">
            智能核验助手
          </Text>
        </HStack>
        {!streaming && text.length > 0 && (
          <Button
            variant="ghost"
            size="sm"
            label={copied ? "已复制" : "复制"}
            icon={
              copied ? <Check className="h-3 w-3 text-success" /> : <Copy className="h-3 w-3" />
            }
            onClick={onCopy}
          />
        )}
      </HStack>
      <div className="pl-0.5">
        <MarkdownContent content={text} streaming={streaming} />
      </div>
    </article>
  );
}

export function AgentStreamPane() {
  const {
    timeline,
    invoices,
    running,
    desktopStatus,
    activeThreadId,
    sessions,
    sessionUsage,
    liveTurnTokens,
    contextTokens,
    contextWindowTokens,
    setActiveNav,
    startPrompt,
    steerTurn,
    abortTurn,
    handleCardAction,
    selectInvoice,
    createNewSession,
    switchSession,
    hydrateFromBackend,
  } = useWorkbenchStore(
    useShallow((s) => ({
      timeline: s.timeline,
      invoices: s.invoices,
      running: s.running,
      desktopStatus: s.desktopStatus,
      activeThreadId: s.activeThreadId,
      sessions: s.sessions,
      sessionUsage: s.sessionUsage,
      liveTurnTokens: s.liveTurnTokens,
      contextTokens: s.contextTokens,
      contextWindowTokens: s.contextWindowTokens,
      setActiveNav: s.setActiveNav,
      startPrompt: s.startPrompt,
      steerTurn: s.steerTurn,
      abortTurn: s.abortTurn,
      handleCardAction: s.handleCardAction,
      selectInvoice: s.selectInvoice,
      createNewSession: s.createNewSession,
      switchSession: s.switchSession,
      hydrateFromBackend: s.hydrateFromBackend,
    })),
  );
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [pendingAttachments, setPendingAttachments] = useState<UploadedAttachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const handleAddFiles = async (files: File[] | FileList) => {
    setUploading(true);
    try {
      const uploaded = await uploadLocalFiles(files);
      if (uploaded.length > 0) {
        setPendingAttachments((prev) => [...prev, ...uploaded]);
      }
    } finally {
      setUploading(false);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLElement>) => {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files.length > 0) {
      void handleAddFiles(e.dataTransfer.files);
    }
  };

  const hasActiveStream = timeline.some((item) => item.kind === "assistant" && item.streaming);
  const grouped = useMemo(() => groupTimelineItems(timeline), [timeline]);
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

  const flashNotice = (msg: string, durationMs = 3600) => {
    setActionNotice(msg);
    setTimeout(() => {
      setActionNotice((prev) => (prev === msg ? null : prev));
    }, durationMs);
  };

  const handleLocalAction = (action: SlashLocalAction) => {
    if (action === "new_session") {
      void createNewSession();
    } else if (action === "export_csv") {
      const currentTitle = sessions.find((s) => s.threadId === activeThreadId)?.title;
      const count = exportBatchInvoicesCsv(invoices, currentTitle);
      flashNotice(
        count > 0 ? `已导出当前批次 ${count} 笔票据明细（CSV）` : "当前批次暂无可导出的票据明细",
      );
    } else if (action === "compact_session") {
      if (running) {
        flashNotice("核验任务执行中，请等待完成后再精简上下文");
        return;
      }
      setActionNotice("正在精简当前对话上下文…");
      void compactActiveSession().then(async (res) => {
        if (res.error) {
          flashNotice(res.error, 4500);
          return;
        }
        if (res.compacted) {
          await hydrateFromBackend();
          const saved = Math.max(0, res.tokensBefore - res.tokensAfter);
          const pct = res.tokensBefore > 0 ? Math.round((saved / res.tokensBefore) * 100) : 0;
          flashNotice(`已精简对话上下文，释放约 ${pct}% 容量，所有已核验票据已保留`, 4500);
        } else {
          flashNotice("当前对话较精简，暂无需压缩");
        }
      });
    }
  };

  const copyReply = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
    } catch {
      // Clipboard unavailable in insecure context
    }
  };

  return (
    <Card padding={0} height="100%">
      <section
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setDragOver(false);
          }
        }}
        onDrop={handleDrop}
        className="no-print relative flex h-full flex-col overflow-hidden"
      >
        {dragOver && (
          <div className="pointer-events-none absolute inset-2 z-20 flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-accent bg-surface/95">
            <Upload className="h-7 w-7 text-accent" />
            <Text size="sm" weight="semibold">
              松开即可上传发票 PDF / OFD 或图片收据
            </Text>
            <Text size="xsm" color="secondary">
              支持多文件上传，图片将自动发送给模型识别
            </Text>
          </div>
        )}

        <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
          <HStack align="center" gap={2}>
            <Sparkles className="h-4 w-4 text-accent" />
            <Text size="sm" weight="semibold">
              智能核验助手
            </Text>
            {sessions.length > 0 && (
              <select
                value={activeThreadId ?? ""}
                onChange={(e) => void switchSession(e.target.value)}
                className="rounded-lg border border-border bg-muted px-2.5 py-1 text-xs font-medium text-primary outline-none"
              >
                {sessions.map((s) => (
                  <option key={s.threadId} value={s.threadId}>
                    {s.title}
                  </option>
                ))}
              </select>
            )}
          </HStack>
          <HStack align="center" gap={2}>
            {running && (
              <HStack align="center" gap={1.5}>
                <StatusDot variant="accent" label="实时核验中" isPulsing />
                <Text size="xsm" color="accent">
                  实时核验中…
                </Text>
              </HStack>
            )}
            <Button
              variant="secondary"
              size="sm"
              label="新批次"
              icon={<Plus className="h-3 w-3" />}
              onClick={() => void createNewSession()}
            />
          </HStack>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
          {timeline.length === 0 && (
            <div className="mx-auto mt-10 max-w-md text-center">
              <VStack align="center" gap={2}>
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-accent-muted text-accent">
                  <Sparkles className="h-5 w-5" />
                </div>
                <Text size="lg" weight="semibold">
                  开始本批次费用报销核验
                </Text>
                <Text size="sm" color="secondary">
                  重复报销预警、费用归类与审批提交前核对均以交互卡片呈现，点选即可完成确认。
                </Text>
              </VStack>
              <VStack gap={2} className="mt-6">
                {QUICK_PROMPTS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => void startPrompt(q)}
                    className="w-full text-left"
                  >
                    <Card padding={3} variant="muted">
                      <Text size="sm">{q}</Text>
                    </Card>
                  </button>
                ))}
              </VStack>
            </div>
          )}

          {grouped.map((entry, idx) => {
            if (entry.kind === "activity") {
              const isActiveBlock = trailingActivityActive && idx === grouped.length - 1;
              return (
                <TurnActivityBlock
                  key={entry.id}
                  tools={entry.tools}
                  thoughts={entry.thoughts}
                  active={isActiveBlock}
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
                  onInspectInvoice={selectInvoice}
                />
              );
            }
            if (item.kind === "assistant") {
              return (
                <AssistantMessageRow
                  key={item.id}
                  text={item.text}
                  streaming={item.streaming}
                  copied={copiedId === item.id}
                  onCopy={() => void copyReply(item.id, item.text)}
                />
              );
            }
            return (
              <div key={item.id}>
                <CardRenderer
                  card={item.card}
                  state={item.state}
                  resolutionLabel={item.resolutionLabel}
                  onAction={(a, l) => void handleCardAction(a, l)}
                  onInspectInvoice={selectInvoice}
                />
              </div>
            );
          })}

          {running && !hasActiveStream && !trailingActivityActive && (
            <TurnActivityBlock tools={[]} active />
          )}

          <div ref={bottomRef} />
        </div>

        <NextStepBar />

        {actionNotice && (
          <div className="mx-4 mb-1.5">
            <Badge variant="info" label={actionNotice} />
          </div>
        )}

        <ChatComposer
          running={running}
          uploading={uploading}
          invoices={invoices}
          pendingAttachments={pendingAttachments}
          visionUnsupported={desktopStatus?.visionSupport === "unsupported"}
          llmModel={desktopStatus?.llmModel ?? ""}
          sessionUsage={sessionUsage}
          liveTurnTokens={liveTurnTokens}
          contextTokens={contextTokens}
          contextWindowTokens={contextWindowTokens}
          onAddFiles={handleAddFiles}
          onRemoveAttachment={(path) =>
            setPendingAttachments((prev) => prev.filter((a) => a.path !== path))
          }
          onClearAttachments={() => setPendingAttachments([])}
          onInspectInvoice={selectInvoice}
          onSubmitPrompt={startPrompt}
          onSteer={steerTurn}
          onAbort={abortTurn}
          onLocalAction={handleLocalAction}
          onOpenUsage={() => setActiveNav("usage")}
        />
      </section>
    </Card>
  );
}
