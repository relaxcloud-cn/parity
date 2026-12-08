import { ClipboardList, RotateCcw, Sparkles } from "lucide-react";
import { type DragEvent, useEffect, useMemo, useRef, useState } from "react";
import {
  type FocusHabitContext,
  applyHabitChanges,
  buildHabitInitialGreeting,
  buildHabitPayloadMessages,
  buildHabitPlaceholder,
  getHabitQuickPrompts,
  isHabitSurveySkipped,
  makeHabitUserItem,
  makeHabitWelcomeItem,
  markHabitSurveySkipped,
  resolveHabitCard,
  streamHabitChat,
} from "../../lib/habitChatApi";
import { groupTimelineItems } from "../../lib/toolDisplay";
import { UPLOAD_ACCEPT, uploadLocalFiles } from "../../lib/uploadApi";
import { useWorkbenchStore } from "../../lib/useWorkbenchStore";
import { finishAssistantMessage, reduceTimelineEvent } from "../../lib/workbenchReducers";
import type { AgUiEvent, MemoryEntry, TimelineItem, UploadedAttachment } from "../../types/agui";
import { AssistantMessageRow } from "../AssistantMessageRow";
import { TurnActivityBlock } from "../TurnActivityBlock";
import { DragUploadOverlay, UnifiedComposer } from "../UnifiedComposer";
import { UserMessageBubble } from "../UserMessageBubble";
import { FocusedHabitBar } from "./FocusedHabitBar";
import { HabitChangeProposalCard, type ProposedHabitChange } from "./HabitChangeProposalCard";
import { HabitOnboardingCard, type HabitSurveyItem } from "./HabitOnboardingCard";

export interface HabitSuggestionItem {
  key: string;
  label: string;
  suggestedContent: string;
  evidence: string;
  sourceCount: number;
}

interface HabitCoachChatProps {
  hasLlm: boolean;
  memoriesCount: number;
  justOnboarded: boolean;
  onSaveHabit: (key: string, content: string) => Promise<boolean>;
  onSyncMemories: (memories: MemoryEntry[]) => void;
  onSyncSuggestions: (suggestions: HabitSuggestionItem[]) => void;
  onPendingProposalChange: (changes: ProposedHabitChange[]) => void;
  draftOverrides?: Record<string, string>;
  onDraftChange?: (key: string, content: string) => void;
  focusedHabit?: FocusHabitContext | null;
  onClearFocus?: () => void;
  onTriggerDiscover: () => void;
}

export function HabitCoachChat({
  hasLlm,
  memoriesCount,
  justOnboarded,
  onSaveHabit,
  onSyncMemories,
  onSyncSuggestions,
  onPendingProposalChange,
  draftOverrides,
  onDraftChange,
  focusedHabit,
  onClearFocus,
  onTriggerDiscover,
}: HabitCoachChatProps) {
  const [showSurvey, setShowSurvey] = useState(
    () => justOnboarded || (memoriesCount === 0 && !isHabitSurveySkipped()),
  );
  const [timeline, setTimeline] = useState<TimelineItem[]>(() => [
    makeHabitWelcomeItem(buildHabitInitialGreeting(hasLlm, memoriesCount, justOnboarded)),
  ]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [pendingAttachments, setPendingAttachments] = useState<UploadedAttachment[]>([]);
  const desktopStatus = useWorkbenchStore((s) => s.desktopStatus);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!focusedHabit) return;
    window.setTimeout(() => {
      inputRef.current?.focus();
    }, 0);
  }, [focusedHabit]);

  useEffect(() => {
    setTimeline((prev) =>
      prev.length === 1 && prev[0]?.id === "welcome"
        ? [makeHabitWelcomeItem(buildHabitInitialGreeting(hasLlm, memoriesCount, justOnboarded))]
        : prev,
    );
  }, [hasLlm, memoriesCount, justOnboarded]);

  const grouped = useMemo(() => groupTimelineItems(timeline), [timeline]);
  const textLen = timeline.reduce(
    (sum, item) => sum + (item.kind === "assistant" || item.kind === "user" ? item.text.length : 0),
    0,
  );
  const scrollKey = `${timeline.length}:${textLen}:${sending ? "1" : "0"}`;
  useEffect(() => {
    if (scrollKey) endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [scrollKey]);

  const handleStreamEvent = (ev: AgUiEvent) => {
    if (ev.type === "STATE_SNAPSHOT") {
      const snap = ev.snapshot as {
        memories?: MemoryEntry[];
        suggestions?: HabitSuggestionItem[];
      };
      if (Array.isArray(snap.memories)) onSyncMemories(snap.memories);
      if (Array.isArray(snap.suggestions)) onSyncSuggestions(snap.suggestions);
      return;
    }
    setTimeline((prev) => reduceTimelineEvent(prev, ev));
  };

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

  const sendText = async (raw: string) => {
    const text = raw.trim();
    const attachmentsToSend = [...pendingAttachments];
    if (sending) return;
    if (!text && attachmentsToSend.length === 0) return;
    if (text === "基于历史票据自动分析习惯") onTriggerDiscover();

    const nextTimeline: TimelineItem[] = [...timeline, makeHabitUserItem(text, attachmentsToSend)];
    setTimeline(nextTimeline);
    setDraft("");
    setPendingAttachments([]);
    setSending(true);

    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      await streamHabitChat(
        buildHabitPayloadMessages(nextTimeline),
        handleStreamEvent,
        focusedHabit,
        ctrl.signal,
        attachmentsToSend,
      );
    } catch (err) {
      if (!(err instanceof DOMException && err.name === "AbortError")) {
        setTimeline((prev) => [
          ...prev,
          makeHabitWelcomeItem("刚刚连接后台失败，请确认本地服务已运行后重试。"),
        ]);
      }
    } finally {
      abortRef.current = null;
      setTimeline((prev) => finishAssistantMessage(prev));
      setSending(false);
    }
  };

  const handleApplyProposal = async (cardId: string, selected: ProposedHabitChange[]) => {
    const payload = selected.map((c) => ({
      op: c.op,
      key: c.key,
      ...(c.content ? { content: c.content } : {}),
    }));
    const data = await applyHabitChanges(payload);
    if (Array.isArray(data.memories)) onSyncMemories(data.memories as MemoryEntry[]);
    if (Array.isArray(data.suggestions)) {
      onSyncSuggestions(data.suggestions as HabitSuggestionItem[]);
    }
    setTimeline((prev) =>
      resolveHabitCard(prev, cardId, `已确认应用 ${selected.length} 项报销记忆调整`),
    );
  };

  const handleCancelProposal = (cardId: string) => {
    setTimeline((prev) => resolveHabitCard(prev, cardId, "已取消本次调整，原有习惯未变动"));
  };

  const handleSurveySubmit = async (items: HabitSurveyItem[]) => {
    let saved = 0;
    for (const item of items) {
      if (await onSaveHabit(item.key, item.content)) saved += 1;
    }
    markHabitSurveySkipped();
    setShowSurvey(false);
    setTimeline((prev) => [
      ...prev,
      makeHabitWelcomeItem(`已保存 **${saved} 条** 报销记忆并同步至左侧，后续核验将自动适用。`),
    ]);
  };

  const handleSurveySkip = () => {
    markHabitSurveySkipped();
    setShowSurvey(false);
    setTimeline((prev) => [
      ...prev,
      makeHabitWelcomeItem(
        "已跳过初始化配置。后续核验过程中，系统将结合历史票据自动归纳习惯建议；如需补充，可随时点击右上角「快速配置」重新打开。",
      ),
    ]);
  };

  const quickPrompts = getHabitQuickPrompts(memoriesCount);
  const hasActiveStream = timeline.some((i) => i.kind === "assistant" && i.streaming);

  const handleDrop = (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files.length > 0) void handleAddFiles(e.dataTransfer.files);
  };

  return (
    <aside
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
      className="relative flex h-full min-h-[480px] flex-col overflow-hidden rounded-[22px] border border-border bg-card shadow-xs"
    >
      {dragOver && <DragUploadOverlay title="松开即可上传图片或制度文档" />}
      <div className="flex items-center justify-between border-b border-border bg-muted px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-accent-muted text-accent">
            <Sparkles className="h-3.5 w-3.5" />
          </span>
          <div>
            <div className="text-[13px] font-semibold text-primary">报销记忆助手</div>
            <div className="text-[10.5px] text-secondary">独立习惯会话 · 实时同步生效</div>
          </div>
        </div>
        <div className="flex items-center gap-1">
          {hasLlm && !showSurvey && (
            <button
              type="button"
              onClick={() => setShowSurvey(true)}
              className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-2.5 py-1 text-[11px] font-medium text-secondary hover:bg-muted"
            >
              <ClipboardList className="h-3 w-3 text-accent" />
              快速配置
            </button>
          )}
          {timeline.length > 1 && (
            <button
              type="button"
              onClick={() =>
                setTimeline([
                  makeHabitWelcomeItem(buildHabitInitialGreeting(hasLlm, memoriesCount, false)),
                ])
              }
              title="重新开始对话"
              className="rounded-full p-1.5 text-secondary hover:bg-muted hover:text-primary"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
        {grouped.map((entry) => {
          if (entry.kind === "activity") {
            return (
              <TurnActivityBlock
                key={entry.id}
                tools={entry.tools}
                active={sending && !hasActiveStream}
              />
            );
          }
          const item = entry.item;
          if (item.kind === "user") {
            return (
              <UserMessageBubble
                key={item.id}
                text={item.text}
                {...(item.attachments ? { attachments: item.attachments } : {})}
                onInspectInvoice={() => {}}
              />
            );
          }
          if (item.kind === "assistant") {
            return (
              <AssistantMessageRow
                key={item.id}
                label="报销记忆助手"
                text={item.text}
                streaming={item.streaming}
                copied={copiedId === item.id}
                onCopy={() => {
                  void navigator.clipboard.writeText(item.text).then(() => {
                    setCopiedId(item.id);
                    setTimeout(() => setCopiedId((p) => (p === item.id ? null : p)), 1500);
                  });
                }}
              />
            );
          }
          if (item.kind === "card" && item.card.card_type === "habit_change_proposal") {
            return (
              <HabitChangeProposalCard
                key={item.id}
                card={item.card}
                resolvedLabel={item.resolutionLabel}
                draftOverrides={draftOverrides}
                onDraftChange={onDraftChange}
                onApply={handleApplyProposal}
                onCancel={handleCancelProposal}
                onSelectionChange={onPendingProposalChange}
              />
            );
          }
          return null;
        })}

        {hasLlm && showSurvey && (
          <HabitOnboardingCard onSubmit={handleSurveySubmit} onSkip={handleSurveySkip} />
        )}

        {sending && !hasActiveStream && grouped[grouped.length - 1]?.kind !== "activity" && (
          <TurnActivityBlock tools={[]} active />
        )}

        {timeline.length === 1 && hasLlm && !sending && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {quickPrompts.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => void sendText(p)}
                className="transition-colors rounded-full border border-accent bg-accent-muted px-3 py-1 text-[11.5px] font-medium text-accent hover:bg-accent-bg hover:text-white"
              >
                {p}
              </button>
            ))}
          </div>
        )}
        <div ref={endRef} />
      </div>

      <UnifiedComposer
        inputRef={inputRef}
        value={draft}
        onChange={setDraft}
        placeholder={buildHabitPlaceholder(hasLlm, focusedHabit)}
        accept={`${UPLOAD_ACCEPT},.txt,.md`}
        disabled={!hasLlm || sending}
        running={sending}
        uploading={uploading}
        canSend={hasLlm && !uploading && (draft.trim().length > 0 || pendingAttachments.length > 0)}
        attachments={pendingAttachments}
        visionUnsupported={desktopStatus?.visionSupport === "unsupported"}
        llmModel={desktopStatus?.llmModel ?? ""}
        onAddFiles={(files) => void handleAddFiles(files)}
        onRemoveAttachment={(path) =>
          setPendingAttachments((prev) => prev.filter((a) => a.path !== path))
        }
        onSubmit={() => void sendText(draft)}
        onStop={() => abortRef.current?.abort()}
        uploadTitle="上传图片、制度文档或参考票据（也支持粘贴或拖入）"
        topBarSlot={
          focusedHabit ? (
            <div className="px-3 pt-2">
              <FocusedHabitBar
                habit={focusedHabit}
                canQuickRun={hasLlm && !sending}
                onQuickAction={(t) => void sendText(t)}
                {...(onClearFocus ? { onClear: onClearFocus } : {})}
              />
            </div>
          ) : undefined
        }
      />
    </aside>
  );
}
