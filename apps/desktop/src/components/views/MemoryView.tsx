import { Plus, RefreshCw, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { ALL_RULE_LABELS, labelForHabitKey } from "../../lib/ruleTemplates";
import { useWorkbenchStore } from "../../lib/useWorkbenchStore";
import { AutoGrowTextarea } from "../sheets/AutoGrowTextarea";
import type { ProposedHabitChange } from "./HabitChangeProposalCard";
import { HabitCoachChat, type HabitSuggestionItem } from "./HabitCoachChat";
import { HabitSuggestionsPanel } from "./HabitSuggestionsPanel";
import { MemoryListItem } from "./MemoryListItem";

const NEW_HABIT_OPTIONS = [
  { key: "custom", label: "自定义报销习惯" },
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
    setFocusedKey((prev) => (prev === key ? null : key));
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
    <div className="apple-enter grid h-full grid-cols-1 gap-4 overflow-hidden px-1 pb-2 lg:grid-cols-[1.15fr_0.85fr]">
      <div className="flex h-full flex-col gap-3 overflow-hidden pr-1">
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-2.5">
            <h2 className="text-[19px] font-semibold tracking-[-0.02em] text-[#1d1d1f]">
              报销习惯
            </h2>
            <span className="apple-num rounded-full bg-black/[0.05] px-2.5 py-0.5 text-[11px] font-medium text-[#6e6e73]">
              {memories.length} 条生效
            </span>
            {pendingProposal.length > 0 && (
              <span className="rounded-full bg-[#0071e3]/12 px-2.5 py-0.5 text-[11px] font-medium text-[#0071e3]">
                {pendingProposal.length} 项待确认变更
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isSpinning}
              onClick={() => void handleDiscoverNow()}
              className="apple-ease inline-flex items-center gap-1.5 rounded-full border border-black/[0.08] bg-white px-3 py-1.5 text-[11.5px] font-medium text-[#424245] hover:bg-[#f5f5f7] active:scale-[0.98] disabled:opacity-50"
            >
              <RefreshCw className={`h-3 w-3 ${isSpinning ? "animate-spin" : ""}`} />
              {discovering ? "分析中…" : "分析历史习惯"}
            </button>
            <button
              type="button"
              onClick={() => setAddingNew((v) => !v)}
              className="apple-ease inline-flex items-center gap-1 rounded-full bg-[#1d1d1f] px-3.5 py-1.5 text-[11.5px] font-medium text-white hover:bg-[#0071e3] active:scale-[0.98]"
            >
              {addingNew ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
              {addingNew ? "收起" : "新增习惯"}
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-2.5 overflow-y-auto pb-6">
          {addingNew && (
            <div className="rounded-[18px] border border-[#0071e3]/25 bg-white p-4 shadow-[0_2px_10px_rgba(0,113,227,0.06)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[12px] font-semibold text-[#1d1d1f]">新增报销习惯</span>
                <select
                  value={newKey}
                  onChange={(e) => setNewKey(e.target.value)}
                  className="rounded-full border border-black/[0.09] bg-[#f5f5f7] px-3 py-1 text-[11.5px] text-[#1d1d1f] outline-none"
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
                className="mt-2.5 w-full resize-y rounded-xl border border-black/[0.09] bg-[#fbfbfd] px-3 py-2 text-[13px] leading-relaxed text-[#1d1d1f] outline-none focus:border-[#0071e3] focus:bg-white"
              />
              <div className="mt-2.5 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAddingNew(false)}
                  className="rounded-full px-3 py-1 text-[11.5px] text-[#6e6e73] hover:bg-black/[0.05]"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={!newContent.trim()}
                  onClick={() => void handleCreateHabit()}
                  className="rounded-full bg-[#0071e3] px-3.5 py-1 text-[11.5px] font-medium text-white hover:bg-[#0077ed] disabled:opacity-40"
                >
                  保存习惯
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
              className="rounded-[16px] border border-[#0071e3]/40 bg-[#f4f8ff]/85 px-4 py-3.5"
            >
              <div className="flex items-center gap-2 text-[11.5px]">
                <span className="rounded-full bg-[#0071e3] px-2 py-0.5 text-[10px] font-medium text-white">
                  待确认新增
                </span>
                <span className="font-semibold text-[#1d1d1f]">
                  {item.label?.trim() || labelForHabitKey(item.key)}
                </span>
              </div>
              <div className="mt-2 rounded-xl bg-white px-2.5 py-1.5 ring-1 ring-[#0071e3]/25 focus-within:ring-2 focus-within:ring-[#0071e3]">
                <AutoGrowTextarea
                  value={draftOverrides[item.key] ?? item.content ?? ""}
                  onChange={(val) => handleEditPendingDraft(item.key, val)}
                  placeholder="可直接编辑待确认的新增习惯…"
                  className="text-[13px] leading-relaxed text-[#1d1d1f]"
                />
              </div>
            </div>
          ))}

          {memories.length === 0 && pendingNewItems.length === 0 ? (
            <div className="apple-surface rounded-[18px] border border-dashed border-black/[0.08] px-6 py-12 text-center text-[13px] text-[#86868b]">
              暂无已生效的报销习惯。点击右上角「新增习惯」，或在右侧对话中直接告诉助手你的报销偏好。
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
    </div>
  );
}
