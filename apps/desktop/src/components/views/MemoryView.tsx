import { Check, Pencil, Plus, RefreshCw, Sparkles, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { ALL_RULE_LABELS } from "../../lib/ruleTemplates";
import { useWorkbenchStore } from "../../lib/useWorkbenchStore";
import { HabitCoachChat, type HabitSuggestionItem } from "./HabitCoachChat";

type RuleSuggestion = HabitSuggestionItem;

function DiscoveryNote({
  item,
  onRemember,
  onIgnore,
}: {
  item: RuleSuggestion;
  onRemember: (key: string, content: string) => Promise<void>;
  onIgnore: (key: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.suggestedContent);
  const [busy, setBusy] = useState(false);

  const commit = async () => {
    if (!draft.trim()) return;
    setBusy(true);
    try {
      await onRemember(item.key, draft.trim());
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-2xl border border-[#0071e3]/18 bg-[#f7faff] px-5 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#1d1d1f]">
          <Sparkles className="h-3.5 w-3.5 text-[#0071e3]" />
          {item.label}
        </span>
        <span className="text-[11px] text-[#86868b]">{item.evidence}</span>
      </div>

      {editing ? (
        <textarea
          rows={3}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          className="mt-2.5 w-full resize-y rounded-xl border border-[#0071e3]/50 bg-white px-3.5 py-2.5 text-[13px] leading-relaxed text-[#1d1d1f] outline-none focus:border-[#0071e3]"
        />
      ) : (
        <p className="mt-2 text-[13px] leading-relaxed text-[#1d1d1f]">{draft}</p>
      )}

      <div className="mt-3 flex items-center gap-2">
        <button
          type="button"
          disabled={busy || !draft.trim()}
          onClick={() => void commit()}
          className="apple-ease inline-flex items-center gap-1 rounded-full bg-[#0071e3] px-3.5 py-1.5 text-[11.5px] font-medium text-white hover:bg-[#0077ed] active:scale-[0.98] disabled:opacity-45"
        >
          <Check className="h-3.5 w-3.5" />
          记住
        </button>
        <button
          type="button"
          onClick={() => setEditing((v) => !v)}
          className="apple-ease inline-flex items-center gap-1 rounded-full border border-black/[0.08] bg-white px-3 py-1.5 text-[11.5px] font-medium text-[#424245] hover:bg-black/[0.04] hover:text-[#1d1d1f]"
        >
          <Pencil className="h-3 w-3" />
          {editing ? "完成编辑" : "改一下"}
        </button>
        <button
          type="button"
          onClick={() => onIgnore(item.key)}
          className="apple-ease rounded-full px-2.5 py-1.5 text-[11.5px] text-[#86868b] hover:bg-black/[0.04] hover:text-[#424245]"
        >
          先不用
        </button>
      </div>
    </div>
  );
}

export function MemoryView() {
  const { memories, desktopStatus, saveMemoryRule, deleteMemoryRule, setMemories } =
    useWorkbenchStore();
  const [suggestions, setSuggestions] = useState<RuleSuggestion[]>([]);
  const [discovering, setDiscovering] = useState(false);
  const [loading, setLoading] = useState(false);
  const [quickNote, setQuickNote] = useState("");
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editingVal, setEditingVal] = useState("");
  const [justOnboarded] = useState(() => {
    try {
      const flag = window.sessionStorage.getItem("habit_just_onboarded") === "1";
      if (flag) window.sessionStorage.removeItem("habit_just_onboarded");
      return flag;
    } catch {
      return false;
    }
  });

  const fetchSuggestions = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const resp = await fetch("/api/memories/suggestions");
      if (resp.ok) {
        const data = (await resp.json()) as {
          suggestions?: RuleSuggestion[];
          discovering?: boolean;
        };
        setSuggestions(Array.isArray(data.suggestions) ? data.suggestions : []);
        setDiscovering(Boolean(data.discovering));
      }
    } catch {
      // Offline / demo mode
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

  const handleDiscoverNow = async () => {
    setDiscovering(true);
    try {
      await fetch("/api/memories/discover", { method: "POST" });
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

  const handleSaveEdit = async (key: string) => {
    if (!editingVal.trim()) return;
    const ok = await saveMemoryRule(key, editingVal.trim());
    if (ok) setEditingKey(null);
  };

  return (
    <div className="apple-enter grid h-full grid-cols-1 gap-4 overflow-hidden px-1 pb-2 lg:grid-cols-[1.15fr_0.85fr]">
      <div className="h-full space-y-5 overflow-y-auto pr-1 pb-10">
        <div className="flex flex-wrap items-end justify-between gap-3 pt-1">
          <div>
            <div className="flex items-center gap-2.5">
              <h2 className="text-[19px] font-semibold tracking-[-0.02em] text-[#1d1d1f]">
                报销习惯
              </h2>
              <span className="apple-num rounded-full bg-black/[0.05] px-2.5 py-0.5 text-[11px] font-medium text-[#6e6e73]">
                已记住 {memories.length} 条
              </span>
            </div>
            <p className="mt-1 text-[12.5px] text-[#86868b]">
              助理在日常核验中会记住你的出行与报销偏好，后续自动套用；你可以随时修改或让它忘掉。
            </p>
          </div>
          <button
            type="button"
            disabled={loading || discovering}
            onClick={() => void handleDiscoverNow()}
            className="apple-ease inline-flex items-center gap-1.5 rounded-full border border-black/[0.08] bg-white px-3.5 py-1.5 text-[12px] font-medium text-[#424245] hover:bg-[#f5f5f7] active:scale-[0.98] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading || discovering ? "animate-spin" : ""}`} />
            {discovering ? "后台提炼中…" : "重新提炼习惯"}
          </button>
        </div>

        {discovering && suggestions.length === 0 && (
          <div className="flex items-center gap-2.5 rounded-2xl border border-[#0071e3]/15 bg-[#f7faff] px-5 py-3.5 text-[12.5px] text-[#424245]">
            <Sparkles className="h-4 w-4 shrink-0 animate-pulse text-[#0071e3]" />
            后台助理正在结合你的历史行程与公开企业地标提炼报销习惯，不影响工作台正常使用…
          </div>
        )}

        {suggestions.length > 0 && (
          <section className="space-y-3">
            <div className="text-[12px] font-medium text-[#6e6e73]">
              助理从历史票据新发现了 {suggestions.length} 条习惯，要记住吗？
            </div>
            {suggestions.map((item) => (
              <DiscoveryNote
                key={item.key}
                item={item}
                onRemember={handleRemember}
                onIgnore={(k) => void handleIgnore(k)}
              />
            ))}
          </section>
        )}

        <section className="apple-surface overflow-hidden rounded-[20px] border border-black/[0.06]">
          <div className="border-b border-black/[0.05] bg-[#fbfbfd] px-5 py-3 text-[12.5px] font-semibold text-[#1d1d1f]">
            助理已记住的习惯
          </div>
          {memories.length === 0 ? (
            <div className="px-6 py-10 text-center text-[13px] text-[#86868b]">
              目前还没有记住任何习惯。点上方「记住」，或在工作台聊天里随口交代一句即可。
            </div>
          ) : (
            <div className="divide-y divide-black/[0.05]">
              {memories.map((item) => (
                <div key={item.key} className="group px-5 py-4">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-[11.5px] text-[#86868b]">
                        <span className="font-medium text-[#424245]">
                          {ALL_RULE_LABELS[item.key] ?? "个人习惯"}
                        </span>
                        <span>·</span>
                        <span className="apple-num">{item.updated_at.slice(0, 10)}</span>
                      </div>
                      {editingKey === item.key ? (
                        <div className="mt-2 space-y-2">
                          <textarea
                            rows={2}
                            value={editingVal}
                            onChange={(e) => setEditingVal(e.target.value)}
                            className="w-full resize-y rounded-xl border border-[#0071e3]/60 bg-white px-3 py-2 text-[13px] leading-relaxed text-[#1d1d1f] outline-none"
                          />
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => void handleSaveEdit(item.key)}
                              className="rounded-full bg-[#0071e3] px-3.5 py-1 text-[11.5px] font-medium text-white"
                            >
                              保存
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingKey(null)}
                              className="rounded-full px-3 py-1 text-[11.5px] text-[#6e6e73] hover:bg-black/[0.05]"
                            >
                              取消
                            </button>
                          </div>
                        </div>
                      ) : (
                        <p className="mt-1 text-[13px] leading-relaxed text-[#1d1d1f]">
                          {item.content}
                        </p>
                      )}
                    </div>

                    {editingKey !== item.key && (
                      <div className="flex shrink-0 items-center gap-1 opacity-0 transition group-hover:opacity-100">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingKey(item.key);
                            setEditingVal(item.content);
                          }}
                          className="rounded-full px-2.5 py-1 text-[11.5px] text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f]"
                        >
                          修改
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteMemoryRule(item.key)}
                          title="忘掉这条习惯"
                          className="rounded-full p-1.5 text-[#86868b] hover:bg-[#ff3b30]/10 hover:text-[#d70015]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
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
            placeholder="也可以直接交代一句习惯，例如：工作日 21 点后从公司打车回家算加班…"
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
      </div>

      <HabitCoachChat
        hasLlm={Boolean(desktopStatus?.hasLlm)}
        memoriesCount={memories.length}
        suggestionsCount={suggestions.length}
        justOnboarded={justOnboarded}
        onSyncMemories={setMemories}
        onSyncSuggestions={setSuggestions}
        onTriggerDiscover={() => void handleDiscoverNow()}
      />
    </div>
  );
}
