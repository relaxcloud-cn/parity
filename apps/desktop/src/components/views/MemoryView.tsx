import { MessageSquare, Plus, RefreshCw, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { ALL_RULE_LABELS, labelForHabitKey } from "../../lib/ruleTemplates";
import { useWorkbenchStore } from "../../lib/useWorkbenchStore";
import { AutoGrowTextarea } from "../sheets/AutoGrowTextarea";
import type { ProposedHabitChange } from "./HabitChangeProposalCard";
import { HabitCoachChat, type HabitSuggestionItem } from "./HabitCoachChat";
import { HabitSuggestionsPanel } from "./HabitSuggestionsPanel";
import { MemoryListItem } from "./MemoryListItem";

const NEW_HABIT_OPTIONS = [
  { key: "custom", label: "自定义报销记忆" },
  ...Object.entries(ALL_RULE_LABELS).map(([key, label]) => ({ key, label })),
];

function readOnboardedFlag(): boolean {
  try {
    const flag = window.sessionStorage.getItem("habit_just_onboarded") === "1";
    if (flag) window.sessionStorage.removeItem("habit_just_onboarded");
    return flag;
  } catch {
    return false;
  }
}

export function MemoryView() {
  const {
    memories,
    desktopStatus,
    saveMemoryRule,
    deleteMemoryRule,
    setMemories,
    setPendingSuggestionCount,
  } = useWorkbenchStore();
  const [suggestions, setSuggestions] = useState<HabitSuggestionItem[]>([]);
  const [discovering, setDiscovering] = useState(false);
  const [loading, setLoading] = useState(false);
  const [addingNew, setAddingNew] = useState(false);
  const [newKey, setNewKey] = useState("custom");
  const [newContent, setNewContent] = useState("");
  const [pendingProposal, setPendingProposal] = useState<ProposedHabitChange[]>([]);
  const [draftOverrides, setDraftOverrides] = useState<Record<string, string>>({});
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  const [justOnboarded] = useState(readOnboardedFlag);
  const [coachOpen, setCoachOpen] = useState(justOnboarded);

  const fetchSuggestions = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const resp = await fetch("/api/memories/suggestions");
      if (resp.ok) {
        const data = (await resp.json()) as {
          suggestions?: HabitSuggestionItem[];
          discovering?: boolean;
        };
        setSuggestions(Array.isArray(data.suggestions) ? data.suggestions : []);
        setDiscovering(Boolean(data.discovering));
      } else {
        setDiscovering(false);
      }
    } catch {
      setDiscovering(false);
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchSuggestions();
  }, [fetchSuggestions]);

  useEffect(() => {
    if (!discovering) return;
    const timer = window.setInterval(() => {
      void fetchSuggestions(true);
    }, 2500);
    return () => window.clearInterval(timer);
  }, [discovering, fetchSuggestions]);

  useEffect(() => {
    setPendingSuggestionCount(suggestions.length);
  }, [suggestions.length, setPendingSuggestionCount]);

  useEffect(() => {
    if (pendingProposal.length === 0) setDraftOverrides({});
  }, [pendingProposal.length]);

  const handleEditPendingDraft = useCallback((key: string, content: string) => {
    setDraftOverrides((prev) => ({ ...prev, [key]: content }));
  }, []);

  const handleDiscoverNow = async () => {
    setDiscovering(true);
    try {
      const resp = await fetch("/api/memories/discover", { method: "POST" });
      if (!resp.ok) {
        setDiscovering(false);
        return;
      }
      const data = (await resp.json()) as { discovering?: boolean };
      setDiscovering(Boolean(data.discovering));
    } catch {
      setDiscovering(false);
    }
  };

  const handleRemember = async (key: string, content: string) => {
    const ok = await saveMemoryRule(key, content);
    if (ok) setSuggestions((prev) => prev.filter((s) => s.key !== key));
  };

  const handleRememberAll = async () => {
    for (const item of suggestions) {
      const ok = await saveMemoryRule(item.key, item.suggestedContent.trim());
      if (ok) setSuggestions((prev) => prev.filter((s) => s.key !== item.key));
    }
  };

  const handleIgnore = async (key: string) => {
    setSuggestions((prev) => prev.filter((s) => s.key !== key));
    try {
      await fetch(`/api/memories/suggestions/${encodeURIComponent(key)}/dismiss`, {
        method: "POST",
      });
    } catch {
      // Ignore offline
    }
  };

  const handleCreateHabit = async () => {
    const text = newContent.trim();
    if (!text) return;
    const key = newKey === "custom" ? `habit_${Date.now().toString(36)}` : newKey;
    if (await saveMemoryRule(key, text)) {
      setNewContent("");
      setNewKey("custom");
      setAddingNew(false);
    }
  };

  const handleToggleFocus = (key: string) => {
    setFocusedKey((prev) => {
      const next = prev === key ? null : key;
      if (next) setCoachOpen(true);
      return next;
    });
  };

  const focusedItem = focusedKey ? memories.find((m) => m.key === focusedKey) : undefined;
  const focusedHabit = focusedItem
    ? {
        key: focusedItem.key,
        label: labelForHabitKey(focusedItem.key),
        content: focusedItem.content,
      }
    : null;

  const existingKeySet = new Set(memories.map((m) => m.key));
  const pendingUpsertByKey = new Map(
    pendingProposal.filter((c) => c.op === "upsert").map((c) => [c.key, c]),
  );
  const pendingDeleteKeys = new Set(
    pendingProposal.filter((c) => c.op === "delete").map((c) => c.key),
  );
  const pendingNewItems = pendingProposal.filter(
    (c) => c.op === "upsert" && !existingKeySet.has(c.key),
  );
  const isSpinning = loading || discovering;

  return (
    <div
      className={`grid h-full grid-cols-1 gap-4 overflow-hidden px-1 pb-2 ${
        coachOpen ? "lg:grid-cols-[1.15fr_0.85fr]" : "mx-auto w-full max-w-4xl"
      }`}
    >
      <div className="flex h-full flex-col gap-3 overflow-hidden pr-1">
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-2.5">
            <h2 className="text-[19px] font-semibold tracking-[-0.02em] text-primary">报销记忆</h2>
            <span className="tabular-nums rounded-full bg-muted px-2.5 py-0.5 text-[11px] font-medium text-secondary">
              {memories.length} 条生效
            </span>
            {pendingProposal.length > 0 && (
              <span className="rounded-full bg-accent-muted px-2.5 py-0.5 text-[11px] font-medium text-accent">
                {pendingProposal.length} 项待确认变更
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setCoachOpen((v) => !v)}
              className={`transition-colors inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11.5px] font-medium active:scale-[0.98] ${
                coachOpen
                  ? "border-accent bg-accent-muted text-accent"
                  : "border-border bg-card text-secondary hover:bg-muted"
              }`}
            >
              <MessageSquare className="h-3 w-3" />
              {coachOpen ? "收起助手" : "记忆助手"}
            </button>
            <button
              type="button"
              disabled={isSpinning}
              onClick={() => void handleDiscoverNow()}
              className="transition-colors inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-[11.5px] font-medium text-secondary hover:bg-muted active:scale-[0.98] disabled:opacity-50"
            >
              <RefreshCw className={`h-3 w-3 ${isSpinning ? "animate-spin" : ""}`} />
              {discovering ? "分析中…" : "提炼历史记忆"}
            </button>
            <button
              type="button"
              onClick={() => setAddingNew((v) => !v)}
              className="transition-opacity inline-flex items-center gap-1 rounded-full bg-accent-bg px-3.5 py-1.5 text-[11.5px] font-medium text-on-accent hover:opacity-90 active:scale-[0.98]"
            >
              {addingNew ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
              {addingNew ? "收起" : "新增记忆"}
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-2.5 overflow-y-auto pb-6">
          {addingNew && (
            <div className="rounded-[18px] border border-accent bg-card p-4 shadow-[0_2px_10px_rgba(59,91,219,0.06)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[12px] font-semibold text-primary">新增报销记忆</span>
                <select
                  value={newKey}
                  onChange={(e) => setNewKey(e.target.value)}
                  className="rounded-full border border-border bg-muted px-3 py-1 text-[11.5px] text-primary outline-none"
                >
                  {NEW_HABIT_OPTIONS.map((opt) => (
                    <option key={opt.key} value={opt.key}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <textarea
                rows={2}
                value={newContent}
                onChange={(e) => setNewContent(e.target.value)}
                placeholder="例如：工作日 21:00 后自公司出发的返程网约车归入加班交通费…"
                className="mt-2.5 w-full resize-y rounded-xl border border-border bg-muted px-3 py-2 text-[13px] leading-relaxed text-primary outline-none focus:border-accent focus:bg-card"
              />
              <div className="mt-2.5 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAddingNew(false)}
                  className="rounded-full px-3 py-1 text-[11.5px] text-secondary hover:bg-muted"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={!newContent.trim()}
                  onClick={() => void handleCreateHabit()}
                  className="rounded-full bg-accent-bg px-3.5 py-1 text-[11.5px] font-medium text-white hover:bg-accent-bg disabled:opacity-40"
                >
                  保存记忆
                </button>
              </div>
            </div>
          )}

          <HabitSuggestionsPanel
            suggestions={suggestions}
            discovering={discovering}
            onRemember={handleRemember}
            onRememberAll={handleRememberAll}
            onIgnore={(k) => void handleIgnore(k)}
          />

          {pendingNewItems.map((item) => (
            <div
              key={`preview_${item.key}`}
              className="rounded-[16px] border border-accent bg-accent-muted/85 px-4 py-3.5"
            >
              <div className="flex items-center gap-2 text-[11.5px]">
                <span className="rounded-full bg-accent-bg px-2 py-0.5 text-[10px] font-medium text-white">
                  待确认新增
                </span>
                <span className="font-semibold text-primary">
                  {item.label?.trim() || labelForHabitKey(item.key)}
                </span>
              </div>
              <div className="mt-2 rounded-xl bg-card px-2.5 py-1.5 ring-1 ring-[#3b5bdb]/25 focus-within:ring-2 focus-within:ring-[#3b5bdb]">
                <AutoGrowTextarea
                  value={draftOverrides[item.key] ?? item.content ?? ""}
                  onChange={(val) => handleEditPendingDraft(item.key, val)}
                  placeholder="可直接编辑待确认的新增记忆…"
                  className="text-[13px] leading-relaxed text-primary"
                />
              </div>
            </div>
          ))}

          {memories.length === 0 && pendingNewItems.length === 0 ? (
            <div className="border border-border bg-card shadow-xs rounded-[18px] border border-dashed border-border px-6 py-12 text-center text-[13px] text-secondary">
              暂无已生效的报销记忆。点击右上角「新增记忆」，或在右侧对话中直接告诉助手你的办公地、客户与归类口径。
            </div>
          ) : (
            memories.map((item) => {
              const rawUpdate = pendingUpsertByKey.get(item.key);
              const pendingUpdate = rawUpdate
                ? {
                    ...rawUpdate,
                    content: draftOverrides[item.key] ?? rawUpdate.content ?? "",
                  }
                : undefined;
              return (
                <MemoryListItem
                  key={item.key}
                  item={item}
                  {...(pendingUpdate ? { pendingUpdate } : {})}
                  pendingDelete={pendingDeleteKeys.has(item.key)}
                  focused={focusedKey === item.key}
                  onEditPending={handleEditPendingDraft}
                  onToggleFocus={handleToggleFocus}
                  onSave={saveMemoryRule}
                  onDelete={deleteMemoryRule}
                />
              );
            })
          )}
        </div>
      </div>

      {coachOpen && (
        <HabitCoachChat
          hasLlm={Boolean(desktopStatus?.hasLlm)}
          memoriesCount={memories.length}
          justOnboarded={justOnboarded}
          onSaveHabit={saveMemoryRule}
          onSyncMemories={setMemories}
          onSyncSuggestions={setSuggestions}
          onPendingProposalChange={setPendingProposal}
          draftOverrides={draftOverrides}
          onDraftChange={handleEditPendingDraft}
          focusedHabit={focusedHabit}
          onClearFocus={() => setFocusedKey(null)}
          onTriggerDiscover={() => void handleDiscoverNow()}
        />
      )}
    </div>
  );
}
