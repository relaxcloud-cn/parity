import { Check, Copy, FileText, Plus, Sparkles, Upload } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import type { SlashLocalAction } from "../lib/slashCommands";
import { groupTimelineItems } from "../lib/toolDisplay";
import { uploadLocalFiles } from "../lib/uploadApi";
import { useWorkbenchStore } from "../lib/useWorkbenchStore";
import type { UploadedAttachment } from "../types/agui";
import { CardRenderer } from "./CardRenderer";
import { ChatComposer } from "./ChatComposer";
import { MarkdownContent } from "./MarkdownContent";
import { NextStepBar } from "./NextStepBar";
import { TurnActivityBlock } from "./TurnActivityBlock";

const QUICK_PROMPTS = [
  "核验已导入的本地发票或海外收据，完成归类并生成贴票单",
  "同步近 30 日飞书邮箱发票并执行重复报销核验（可选）",
  "同步飞书历史报销审批并初始化分类规则",
];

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
    openPrintPreview,
    startPrompt,
    steerTurn,
    abortTurn,
    handleCardAction,
    selectInvoice,
    createNewSession,
    switchSession,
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
      openPrintPreview: s.openPrintPreview,
      startPrompt: s.startPrompt,
      steerTurn: s.steerTurn,
      abortTurn: s.abortTurn,
      handleCardAction: s.handleCardAction,
      selectInvoice: s.selectInvoice,
      createNewSession: s.createNewSession,
      switchSession: s.switchSession,
    })),
  );
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [pendingAttachments, setPendingAttachments] = useState<UploadedAttachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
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

  const handleLocalAction = (action: SlashLocalAction) => {
    if (action === "new_session") {
      void createNewSession();
    } else if (action === "open_print") {
      openPrintPreview();
    } else if (action === "open_settings") {
      setActiveNav("settings");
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
      className="no-print apple-surface relative flex h-full flex-col overflow-hidden rounded-[20px]"
    >
      {dragOver && (
        <div className="pointer-events-none absolute inset-2 z-20 flex flex-col items-center justify-center rounded-[18px] border-2 border-dashed border-[#0071e3] bg-white/90 backdrop-blur-xs">
          <Upload className="h-7 w-7 text-[#0071e3]" />
          <p className="mt-2 text-[13.5px] font-semibold text-[#1d1d1f]">
            松开即可上传发票 PDF / OFD 或图片收据
          </p>
          <p className="mt-1 text-[11.5px] text-[#6e6e73]">
            支持多文件上传，图片将自动发送给模型识别
          </p>
        </div>
      )}
      <div className="flex items-center justify-between border-b border-black/[0.05] px-5 py-3">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex items-center gap-2 text-[13px] font-semibold tracking-[-0.01em] text-[#1d1d1f]">
            <Sparkles className="h-4 w-4 text-[#0071e3]" />
            智能核验助手
          </span>
          {sessions.length > 0 && (
            <select
              value={activeThreadId ?? ""}
              onChange={(e) => void switchSession(e.target.value)}
              className="rounded-full border border-black/[0.07] bg-[#f5f5f7] px-2.5 py-1 text-[11px] font-medium text-[#424245] outline-none hover:border-black/[0.15]"
            >
              {sessions.map((s) => (
                <option key={s.threadId} value={s.threadId}>
                  {s.title}
                </option>
              ))}
            </select>
          )}
        </div>
        <div className="flex items-center gap-2">
          {running && (
            <span className="inline-flex items-center gap-1.5 text-[11.5px] text-[#0071e3]">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#0071e3]" />
              实时核验中…
            </span>
          )}
          <button
            type="button"
            onClick={() => void createNewSession()}
            className="apple-ease inline-flex items-center gap-1 rounded-full border border-black/[0.08] bg-white px-2.5 py-1 text-[11px] font-medium text-[#424245] hover:bg-[#f5f5f7] active:scale-[0.97]"
          >
            <Plus className="h-3 w-3" />
            新批次
          </button>
        </div>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto px-5 py-5">
        {timeline.length === 0 && (
          <div className="apple-enter mx-auto mt-10 max-w-md text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#0071e3]/[0.08] text-[#0071e3]">
              <Sparkles className="h-5 w-5" />
            </div>
            <h2 className="mt-4 text-[17px] font-semibold tracking-[-0.02em] text-[#1d1d1f]">
              开始本周期票据核验
            </h2>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-[#6e6e73]">
              重复报销预警、费用归类与审批提交前核对均以交互卡片呈现，点选即可完成确认。
            </p>
            <div className="mt-6 flex flex-col gap-2">
              {QUICK_PROMPTS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => void startPrompt(q)}
                  className="apple-ease rounded-2xl border border-black/[0.07] bg-[#f5f5f7]/75 px-4 py-3 text-left text-[12.5px] text-[#1d1d1f] hover:border-[#0071e3]/30 hover:bg-[#0071e3]/[0.05] active:scale-[0.99]"
                >
                  {q}
                </button>
              ))}
            </div>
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
              <div key={item.id} className="apple-enter flex flex-col items-end gap-1.5">
                {item.attachments && item.attachments.length > 0 && (
                  <div className="flex max-w-[82%] flex-wrap justify-end gap-1.5">
                    {item.attachments.map((att) =>
                      att.isImage ? (
                        <a
                          key={att.path}
                          href={att.url}
                          target="_blank"
                          rel="noreferrer"
                          className="overflow-hidden rounded-xl border border-black/[0.08] bg-white shadow-xs"
                        >
                          <img
                            src={att.url}
                            alt={att.filename}
                            className="max-h-36 max-w-[180px] object-cover"
                          />
                        </a>
                      ) : (
                        <a
                          key={att.path}
                          href={att.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-xl border border-black/[0.08] bg-[#f5f5f7] px-2.5 py-1.5 text-[11.5px] font-medium text-[#1d1d1f] hover:bg-black/[0.06]"
                        >
                          <FileText className="h-3.5 w-3.5 text-[#0071e3]" />
                          <span className="max-w-[160px] truncate">{att.filename}</span>
                        </a>
                      ),
                    )}
                  </div>
                )}
                <div className="max-w-[82%] rounded-[20px] rounded-br-[6px] bg-[#0071e3] px-4 py-2.5 text-[13px] leading-relaxed text-white shadow-[0_1px_2px_rgba(0,113,227,0.22)]">
                  {item.text}
                </div>
              </div>
            );
          }
          if (item.kind === "assistant") {
            return (
              <article key={item.id} className="apple-enter group space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#86868b]">
                    <Sparkles className="h-3 w-3 text-[#0071e3]" />
                    智能核验助手
                  </span>
                  {!item.streaming && item.text.length > 0 && (
                    <button
                      type="button"
                      onClick={() => void copyReply(item.id, item.text)}
                      className="apple-ease inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] text-[#86868b] opacity-0 hover:bg-black/[0.04] hover:text-[#1d1d1f] group-hover:opacity-100"
                    >
                      {copiedId === item.id ? (
                        <>
                          <Check className="h-3 w-3 text-[#34c759]" />
                          已复制
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          复制
                        </>
                      )}
                    </button>
                  )}
                </div>
                <div className="pl-0.5">
                  <MarkdownContent content={item.text} streaming={item.streaming} />
                </div>
              </article>
            );
          }
          return (
            <div key={item.id} className="apple-enter">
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
  );
}
