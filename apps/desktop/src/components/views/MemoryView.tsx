import { Plus, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { labelForHabitKey } from "../../lib/ruleTemplates";
import { useWorkbenchStore } from "../../lib/useWorkbenchStore";
import { AutoGrowTextarea } from "../sheets/AutoGrowTextarea";
import type { ProposedHabitChange } from "./HabitChangeProposalCard";
import { HabitCoachChat, type HabitSuggestionItem } from "./HabitCoachChat";
import { HabitSuggestionsPanel } from "./HabitSuggestionsPanel";
import { MemoryListItem } from "./MemoryListItem";

type LeftTab = "habits" | "suggestions";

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
  const [leftTab, setLeftTab] = useState<LeftTab>("habits");
  const [suggestions, setSuggestions] = useState<HabitSuggestionItem[]>([]);
  const [discovering, setDiscovering] = useState(false);
  const [loading, setLoading] = useState(false);
  const [quickNote, setQuickNote] = useState("");
  const [pendingProposal, setPendingProposal] = useState<ProposedHabitChange[]>([]);
  const [draftOverrides, setDraftOverrides] = useState<Record<string, string>>({});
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
    if (pendingProposal.length > 0) setLeftTab("habits");
    else setDraftOverrides({});
  }, [pendingProposal.length]);

  const handleEditPendingDraft = useCallback((key: string, content: string) => {
    setDraftOverrides((prev) => ({ ...prev, [key]: content }));
  }, []);

  const handleDiscoverNow = async () => {
    setLeftTab("suggestions");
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
    if (ok) {
      setSuggestions((prev) => prev.filter((s) => s.key !== key));
    }
  };

  const handleRememberAll = async () => {
    for (const item of suggestions) {
      const ok = await saveMemoryRule(item.key, item.suggestedContent.trim());
      if (ok) {
        setSuggestions((prev) => prev.filter((s) => s.key !== item.key));
      }
    }
    setLeftTab("habits");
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

  const handleQuickAdd = async () => {
    const text = quickNote.trim();
    if (!text) return;
    const key = `habit_${Date.now().toString(36)}`;
    const ok = await saveMemoryRule(key, text);
    if (ok) setQuickNote("");
  };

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

  const hasPendingBadge = suggestions.length > 0 || discovering;
  const badgeLabel = discovering && suggestions.length === 0 ? "…" : suggestions.length;
  const isSpinning = loading || discovering;

  return (
    <div className="apple-enter grid h-full grid-cols-1 gap-4 overflow-hidden px-1 pb-2 lg:grid-cols-[1.15fr_0.85fr]">
      <div className="flex h-full flex-col gap-3.5 overflow-hidden pr-1">
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
          <div className="flex items-center gap-3">
            <h2 className="text-[19px] font-semibold tracking-[-0.02em] text-[#1d1d1f]">
              报销习惯
            </h2>
            <div className="flex rounded-[12px] bg-black/[0.05] p-0.5 text-[12px]">
              <button
                type="button"
                onClick={() => setLeftTab("habits")}
                className={`apple-ease rounded-[10px] px-3 py-1 font-medium ${
                  leftTab === "habits"
                    ? "bg-white text-[#1d1d1f] shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
                    : "text-[#6e6e73] hover:text-[#1d1d1f]"
                }`}
              >
                已记住（{memories.length}）
              </button>
              <button
                type="button"
                onClick={() => setLeftTab("suggestions")}
                className={`apple-ease inline-flex items-center gap-1.5 rounded-[10px] px-3 py-1 font-medium ${
                  leftTab === "suggestions"
                    ? "bg-white text-[#1d1d1f] shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
                    : "text-[#6e6e73] hover:text-[#1d1d1f]"
                }`}
              >
                待确认建议
                {hasPendingBadge && (
                  <span
                    className={`apple-num rounded-full px-1.5 py-0.2 text-[10.5px] font-semibold ${
                      leftTab === "suggestions"
                        ? "bg-[#0071e3]/12 text-[#0071e3]"
                        : "bg-[#0071e3] text-white"
                    }`}
                  >
                    {badgeLabel}
                  </span>
                )}
              </button>
            </div>
          </div>

          <button
            type="button"
            disabled={isSpinning}
            onClick={() => void handleDiscoverNow()}
            className="apple-ease inline-flex items-center gap-1.5 rounded-full border border-black/[0.08] bg-white px-3.5 py-1.5 text-[12px] font-medium text-[#424245] hover:bg-[#f5f5f7] active:scale-[0.98] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isSpinning ? "animate-spin" : ""}`} />
            {discovering ? "提炼中…" : "重新提炼习惯"}
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto pb-8">
          {leftTab === "suggestions" ? (
            <HabitSuggestionsPanel
              suggestions={suggestions}
              discovering={discovering}
              onRemember={handleRemember}
              onRememberAll={handleRememberAll}
              onIgnore={(k) => void handleIgnore(k)}
            />
          ) : (
            <>
              <section className="apple-surface overflow-hidden rounded-[20px] border border-black/[0.06]">
                <div className="flex items-center justify-between border-b border-black/[0.05] bg-[#fbfbfd] px-5 py-3 text-[12.5px] font-semibold text-[#1d1d1f]">
                  <span>助理已记住的习惯</span>
                  {pendingProposal.length > 0 && (
                    <span className="rounded-full bg-[#0071e3]/10 px-2.5 py-0.5 text-[11px] font-medium text-[#0071e3]">
                      右侧已勾选 {pendingProposal.length} 项待确认变更
                    </span>
                  )}
                </div>
                {memories.length === 0 && pendingNewItems.length === 0 ? (
                  <div className="px-6 py-10 text-center text-[13px] text-[#86868b]">
                    目前还没有记住任何习惯。可切到「待确认建议」采纳，或在右侧直接交代。
                  </div>
                ) : (
                  <div className="divide-y divide-black/[0.05]">
                    {pendingNewItems.map((item) => (
                      <div
                        key={`preview_${item.key}`}
                        className="border-l-2 border-[#0071e3] bg-[#f4f8ff]/85 px-5 py-3.5"
                      >
                        <div className="flex items-center gap-2 text-[11.5px]">
                          <span className="rounded-full bg-[#0071e3] px-2 py-0.5 text-[10px] font-medium text-white">
                            待确认新增
                          </span>
                          <span className="font-medium text-[#1d1d1f]">
                            {item.label?.trim() || labelForHabitKey(item.key)}
                          </span>
                        </div>
                        <div className="mt-1.5 rounded-lg bg-white px-2 py-1 ring-1 ring-[#0071e3]/25 focus-within:ring-2 focus-within:ring-[#0071e3]">
                          <AutoGrowTextarea
                            value={draftOverrides[item.key] ?? item.content ?? ""}
                            onChange={(val) => handleEditPendingDraft(item.key, val)}
                            placeholder="可直接编辑待确认的新增习惯…"
                            className="text-[13px] leading-relaxed text-[#1d1d1f]"
                          />
                        </div>
                      </div>
                    ))}
                    {memories.map((item) => {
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
                          onEditPending={handleEditPendingDraft}
                          onSave={saveMemoryRule}
                          onDelete={deleteMemoryRule}
                        />
                      );
                    })}
                  </div>
                )}
              </section>

              <div className="flex items-center gap-2 rounded-2xl border border-black/[0.07] bg-white px-4 py-2.5 shadow-[0_1px_4px_rgba(0,0,0,0.02)]">
                <input
                  value={quickNote}
                  onChange={(e) => setQuickNote(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void handleQuickAdd();
                  }}
                  placeholder="直接交代一句习惯，例如：工作日 21 点后从公司打车回家算加班…"
                  className="flex-1 bg-transparent text-[13px] text-[#1d1d1f] outline-none placeholder:text-[#86868b]"
                />
                <button
                  type="button"
                  disabled={!quickNote.trim()}
                  onClick={() => void handleQuickAdd()}
                  className="apple-ease inline-flex shrink-0 items-center gap-1 rounded-full bg-[#1d1d1f] px-3.5 py-1.5 text-[11.5px] font-medium text-white hover:bg-[#0071e3] active:scale-[0.98] disabled:opacity-30"
                >
                  <Plus className="h-3.5 w-3.5" />
                  记住
                </button>
              </div>
            </>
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
        onTriggerDiscover={() => void handleDiscoverNow()}
      />
    </div>
  );
}
