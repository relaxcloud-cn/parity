import { ClipboardList, Loader2, RotateCcw, Sparkles } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  type FocusHabitContext,
  applyHabitChanges,
  applyHabitEvent,
  streamHabitChat,
} from "../../lib/habitChatApi";
import { groupTimelineItems } from "../../lib/toolDisplay";
import type { AgUiEvent, MemoryEntry, TimelineItem } from "../../types/agui";
import { MarkdownContent } from "../MarkdownContent";
import { TurnActivityBlock } from "../TurnActivityBlock";
import { HabitChangeProposalCard, type ProposedHabitChange } from "./HabitChangeProposalCard";
import { HabitCoachComposer } from "./HabitCoachComposer";
import { HabitOnboardingCard, type HabitSurveyItem } from "./HabitOnboardingCard";

const SKIP_STORAGE_KEY = "invoice_agent_habit_survey_skipped";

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

function buildInitialGreeting(
  hasLlm: boolean,
  memoriesCount: number,
  justOnboarded: boolean,
): string {
  if (!hasLlm) {
    return "请先前往左侧「偏好设置」完成智能引擎配置，即可在此通过对话建立与维护报销记忆。";
  }
  if (memoriesCount === 0) {
    const prefix = justOnboarded ? "智能引擎已就绪。" : "欢迎使用报销记忆配置。";
    return `${prefix}您可填写下方快速配置表单（均为选填，可随时跳过），或直接在此输入您的报销偏好与习惯。`;
  }
  return "当前为独立报销记忆会话（与工作台核验隔离）。您可直接指令新增、拆分、修改或删除左侧记忆，确认后即时生效。";
}

function makeWelcomeItem(text: string): TimelineItem {
  return { kind: "assistant", id: "welcome", text, streaming: false };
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
  const [showSurvey, setShowSurvey] = useState(() => {
    if (justOnboarded) return true;
    try {
      return memoriesCount === 0 && window.localStorage.getItem(SKIP_STORAGE_KEY) !== "1";
    } catch {
      return memoriesCount === 0;
    }
  });
  const [timeline, setTimeline] = useState<TimelineItem[]>(() => [
    makeWelcomeItem(buildInitialGreeting(hasLlm, memoriesCount, justOnboarded)),
  ]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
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
        ? [makeWelcomeItem(buildInitialGreeting(hasLlm, memoriesCount, justOnboarded))]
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
    setTimeline((prev) => applyHabitEvent(prev, ev));
  };

  const sendText = async (raw: string) => {
    const text = raw.trim();
    if (!text || sending) return;
    if (text === "基于历史票据自动分析习惯") onTriggerDiscover();

    const nextTimeline: TimelineItem[] = [
      ...timeline,
      { kind: "user", id: `u_${Date.now()}`, text },
    ];
    setTimeline(nextTimeline);
    setDraft("");
    setSending(true);

    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      const payloadMessages = nextTimeline
        .filter(
          (m): m is Extract<TimelineItem, { kind: "user" | "assistant" }> =>
            (m.kind === "user" || m.kind === "assistant") && m.text.trim().length > 0,
        )
        .map((m) => ({ role: m.kind, content: m.text }));
      await streamHabitChat(payloadMessages, handleStreamEvent, focusedHabit, ctrl.signal);
    } catch (err) {
      if (!(err instanceof DOMException && err.name === "AbortError")) {
        setTimeline((prev) => [
          ...prev,
          makeWelcomeItem("刚刚连接后台失败，请确认本地服务已运行后重试。"),
        ]);
      }
    } finally {
      abortRef.current = null;
      setTimeline((prev) =>
        prev.map((i) => (i.kind === "assistant" && i.streaming ? { ...i, streaming: false } : i)),
      );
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
      prev.map((item) =>
        item.kind === "card" && item.id === cardId
          ? {
              ...item,
              state: "resolved",
              resolutionLabel: `已确认应用 ${selected.length} 项报销记忆调整`,
            }
          : item,
      ),
    );
  };

  const handleCancelProposal = (cardId: string) => {
    setTimeline((prev) =>
      prev.map((item) =>
        item.kind === "card" && item.id === cardId
          ? { ...item, state: "resolved", resolutionLabel: "已取消本次调整，原有习惯未变动" }
          : item,
      ),
    );
  };

  const handleSurveySubmit = async (items: HabitSurveyItem[]) => {
    let saved = 0;
    for (const item of items) {
      if (await onSaveHabit(item.key, item.content)) saved += 1;
    }
    try {
      window.localStorage.setItem(SKIP_STORAGE_KEY, "1");
    } catch {
      // ignore
    }
    setShowSurvey(false);
    setTimeline((prev) => [
      ...prev,
      makeWelcomeItem(`已保存 **${saved} 条** 报销记忆并同步至左侧，后续核验将自动适用。`),
    ]);
  };

  const handleSurveySkip = () => {
    try {
      window.localStorage.setItem(SKIP_STORAGE_KEY, "1");
    } catch {
      // ignore
    }
    setShowSurvey(false);
    setTimeline((prev) => [
      ...prev,
      makeWelcomeItem(
        "已跳过初始化配置。后续核验过程中，系统将结合历史票据自动归纳习惯建议；如需补充，可随时点击右上角「快速配置」重新打开。",
      ),
    ]);
  };

  const quickPrompts =
    memoriesCount === 0
      ? ["引导我逐项配置报销记忆", "基于历史票据自动提炼记忆"]
      : ["梳理并规范现有报销记忆", "调整加班打车时间段口径"];

  const hasActiveStream = timeline.some((i) => i.kind === "assistant" && i.streaming);

  return (
    <aside className="border border-border bg-card shadow-xs flex h-full min-h-[480px] flex-col overflow-hidden rounded-[22px] border border-border">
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
                setTimeline([makeWelcomeItem(buildInitialGreeting(hasLlm, memoriesCount, false))])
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
              <div key={item.id} className="flex justify-end">
                <div className="max-w-[88%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-accent-bg px-3.5 py-2 text-[12.5px] leading-relaxed text-white">
                  {item.text}
                </div>
              </div>
            );
          }
          if (item.kind === "assistant") {
            return (
              <div key={item.id} className="flex justify-start">
                <div className="max-w-[94%] rounded-2xl rounded-bl-md bg-muted px-3.5 py-2.5 text-[12.5px] text-primary">
                  <MarkdownContent content={item.text} streaming={item.streaming} />
                </div>
              </div>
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
          <div className="flex justify-start">
            <div className="inline-flex items-center gap-2 rounded-2xl rounded-bl-md bg-muted px-3.5 py-2 text-[12px] text-secondary">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
              正在思考并同步习惯…
            </div>
          </div>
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

      <HabitCoachComposer
        inputRef={inputRef}
        draft={draft}
        hasLlm={hasLlm}
        sending={sending}
        focusedHabit={focusedHabit}
        onChangeDraft={setDraft}
        onSend={(t) => void sendText(t)}
        onStop={() => abortRef.current?.abort()}
        onClearFocus={onClearFocus}
      />
    </aside>
  );
}
