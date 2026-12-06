import { ArrowUp, ClipboardList, Loader2, RotateCcw, Sparkles } from "lucide-react";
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
import { FocusedHabitBar } from "./FocusedHabitBar";
import { HabitChangeProposalCard, type ProposedHabitChange } from "./HabitChangeProposalCard";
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
    return "请先前往左侧「偏好设置」完成智能引擎配置，即可在此通过对话建立与维护报销习惯。";
  }
  if (memoriesCount === 0) {
    const prefix = justOnboarded ? "智能引擎已就绪。" : "欢迎使用报销习惯配置。";
    return `${prefix}您可填写下方快速配置表单（均为选填，可随时跳过），或直接在此输入您的报销偏好与习惯。`;
  }
  return "当前为独立报销习惯会话（与工作台核验隔离）。您可直接指令新增、拆分、修改或删除左侧习惯，确认后即时生效。";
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

    try {
      const payloadMessages = nextTimeline
        .filter(
          (m): m is Extract<TimelineItem, { kind: "user" | "assistant" }> =>
            (m.kind === "user" || m.kind === "assistant") && m.text.trim().length > 0,
        )
        .map((m) => ({ role: m.kind, content: m.text }));
      await streamHabitChat(payloadMessages, handleStreamEvent, focusedHabit);
    } catch {
      setTimeline((prev) => [
        ...prev,
        makeWelcomeItem("刚刚连接后台失败，请确认本地服务已运行后重试。"),
      ]);
    } finally {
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
              resolutionLabel: `已确认应用 ${selected.length} 项报销习惯调整`,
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
      makeWelcomeItem(`已保存 **${saved} 条** 报销习惯并同步至左侧，后续核验将自动适用。`),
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
      ? ["引导我逐项配置报销习惯", "基于历史票据自动分析习惯"]
      : ["梳理并规范现有报销习惯", "调整加班打车时间段口径"];

  const hasActiveStream = timeline.some((i) => i.kind === "assistant" && i.streaming);

  return (
    <aside className="apple-surface flex h-full min-h-[480px] flex-col overflow-hidden rounded-[22px] border border-black/[0.06]">
      <div className="flex items-center justify-between border-b border-black/[0.05] bg-[#fbfbfd] px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#0071e3]/10 text-[#0071e3]">
            <Sparkles className="h-3.5 w-3.5" />
          </span>
          <div>
            <div className="text-[13px] font-semibold text-[#1d1d1f]">报销习惯助手</div>
            <div className="text-[10.5px] text-[#86868b]">独立习惯会话 · 实时同步生效</div>
          </div>
        </div>
        <div className="flex items-center gap-1">
          {hasLlm && !showSurvey && (
            <button
              type="button"
              onClick={() => setShowSurvey(true)}
              className="inline-flex items-center gap-1 rounded-full border border-black/[0.08] bg-white px-2.5 py-1 text-[11px] font-medium text-[#424245] hover:bg-[#f5f5f7]"
            >
              <ClipboardList className="h-3 w-3 text-[#0071e3]" />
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
              className="rounded-full p-1.5 text-[#86868b] hover:bg-black/[0.05] hover:text-[#1d1d1f]"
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
                <div className="max-w-[88%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-[#0071e3] px-3.5 py-2 text-[12.5px] leading-relaxed text-white">
                  {item.text}
                </div>
              </div>
            );
          }
          if (item.kind === "assistant") {
            return (
              <div key={item.id} className="flex justify-start">
                <div className="max-w-[94%] rounded-2xl rounded-bl-md bg-[#f5f5f7] px-3.5 py-2.5 text-[12.5px] text-[#1d1d1f]">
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
            <div className="inline-flex items-center gap-2 rounded-2xl rounded-bl-md bg-[#f5f5f7] px-3.5 py-2 text-[12px] text-[#6e6e73]">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0071e3]" />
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
                className="apple-ease rounded-full border border-[#0071e3]/20 bg-[#f4f8ff] px-3 py-1 text-[11.5px] font-medium text-[#0071e3] hover:bg-[#0071e3] hover:text-white"
              >
                {p}
              </button>
            ))}
          </div>
        )}
        <div ref={endRef} />
      </div>

      <div className="border-t border-black/[0.05] bg-white p-3">
        {focusedHabit && (
          <FocusedHabitBar
            habit={focusedHabit}
            canQuickRun={hasLlm && !sending}
            onQuickAction={(p) => void sendText(p)}
            {...(onClearFocus ? { onClear: onClearFocus } : {})}
          />
        )}
        <div className="flex items-end gap-2 rounded-2xl border border-black/[0.09] bg-[#f9f9fb] px-3 py-2 focus-within:border-[#0071e3]/50 focus-within:bg-white">
          <textarea
            ref={inputRef}
            rows={2}
            value={draft}
            disabled={!hasLlm || sending}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void sendText(draft);
              }
            }}
            placeholder={
              !hasLlm
                ? "请先前往「偏好设置」完成智能引擎配置…"
                : focusedHabit
                  ? `直接说想怎么改「${focusedHabit.label}」…`
                  : "输入报销习惯调整指令，例如：区分客户拜访与加班交通口径…"
            }
            className="max-h-28 flex-1 resize-none bg-transparent text-[12.5px] leading-relaxed text-[#1d1d1f] outline-none placeholder:text-[#86868b] disabled:opacity-50"
          />
          <button
            type="button"
            disabled={!hasLlm || sending || !draft.trim()}
            onClick={() => void sendText(draft)}
            className="apple-ease flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#0071e3] text-white hover:bg-[#0077ed] active:scale-[0.96] disabled:opacity-35"
          >
            <ArrowUp className="h-4 w-4" />
          </button>
        </div>
      </div>
    </aside>
  );
}
