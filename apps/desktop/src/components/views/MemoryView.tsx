import { BookMarked, Check, Plus, RefreshCw, Sparkles, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { ALL_RULE_LABELS } from "../../lib/ruleTemplates";
import { useWorkbenchStore } from "../../lib/useWorkbenchStore";

interface RuleSuggestion {
  key: string;
  label: string;
  suggestedContent: string;
  evidence: string;
  sourceCount: number;
}

function SuggestionCard({
  item,
  onApprove,
  onDismiss,
}: {
  item: RuleSuggestion;
  onApprove: (key: string, content: string) => Promise<void>;
  onDismiss: (key: string) => void;
}) {
  const [content, setContent] = useState(item.suggestedContent);
  const [busy, setBusy] = useState(false);

  const approve = async () => {
    if (!content.trim()) return;
    setBusy(true);
    try {
      await onApprove(item.key, content.trim());
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-2xl border border-[#0071e3]/20 bg-gradient-to-b from-[#f5f9ff]/90 to-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-[#0071e3]/12 text-[#0071e3]">
            <Sparkles className="h-3.5 w-3.5" />
          </span>
          <span className="text-[13px] font-semibold text-[#1d1d1f]">{item.label}</span>
          <span className="rounded-full bg-[#0071e3]/10 px-2 py-0.5 text-[10.5px] font-medium text-[#0071e3]">
            待审批
          </span>
        </div>
        <span className="text-[11px] text-[#6e6e73]">{item.evidence}</span>
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <input
          value={content}
          onChange={(e) => setContent(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void approve();
          }}
          className="min-w-[240px] flex-1 rounded-xl border border-black/[0.08] bg-white px-3 py-1.5 text-[12.5px] text-[#1d1d1f] outline-none focus:border-[#0071e3]"
        />
        <button
          type="button"
          disabled={busy || !content.trim()}
          onClick={() => void approve()}
          className="apple-ease inline-flex items-center gap-1 rounded-full bg-[#0071e3] px-3.5 py-1.5 text-[11.5px] font-medium text-white hover:bg-[#0077ed] active:scale-[0.98] disabled:opacity-45"
        >
          <Check className="h-3.5 w-3.5" />
          采纳生效
        </button>
        <button
          type="button"
          onClick={() => onDismiss(item.key)}
          title="暂不需要此规则"
          className="apple-ease inline-flex items-center gap-1 rounded-full border border-black/[0.08] bg-white px-2.5 py-1.5 text-[11.5px] font-medium text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f]"
        >
          <X className="h-3.5 w-3.5" />
          忽略
        </button>
      </div>
    </div>
  );
}

export function MemoryView() {
  const { memories, saveMemoryRule, deleteMemoryRule } = useWorkbenchStore();
  const [suggestions, setSuggestions] = useState<RuleSuggestion[]>([]);
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [quickRule, setQuickRule] = useState("");
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editingVal, setEditingVal] = useState("");

  const fetchSuggestions = useCallback(async () => {
    setLoading(true);
    try {
      const resp = await fetch("/api/memories/suggestions");
      if (resp.ok) {
        const data = (await resp.json()) as { suggestions?: RuleSuggestion[] };
        setSuggestions(Array.isArray(data.suggestions) ? data.suggestions : []);
      }
    } catch {
      // Offline / demo mode
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchSuggestions();
  }, [fetchSuggestions]);

  const visibleSuggestions = suggestions.filter((s) => !dismissed.has(s.key));

  const handleApprove = async (key: string, content: string) => {
    const ok = await saveMemoryRule(key, content);
    if (ok) {
      setSuggestions((prev) => prev.filter((s) => s.key !== key));
    }
  };

  const handleQuickAdd = async () => {
    const text = quickRule.trim();
    if (!text) return;
    const key = `rule_${Date.now().toString(36)}`;
    const ok = await saveMemoryRule(key, text);
    if (ok) setQuickRule("");
  };

  const handleSaveEdit = async (key: string) => {
    if (!editingVal.trim()) return;
    const ok = await saveMemoryRule(key, editingVal.trim());
    if (ok) setEditingKey(null);
  };

  return (
    <div className="apple-enter h-full overflow-y-auto px-2 pb-10">
      <div className="mx-auto max-w-4xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-black/[0.06] bg-white px-5 py-4">
          <div>
            <div className="flex items-center gap-2.5">
              <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-[#1d1d1f]">
                归类规则审批中心
              </h2>
              <span className="apple-num rounded-full bg-[#34c759]/12 px-2.5 py-0.5 text-[11px] font-medium text-[#1d7a36]">
                已生效 {memories.length} 条
              </span>
              {visibleSuggestions.length > 0 && (
                <span className="apple-num rounded-full bg-[#0071e3]/10 px-2.5 py-0.5 text-[11px] font-medium text-[#0071e3]">
                  待审批 {visibleSuggestions.length} 条
                </span>
              )}
            </div>
            <p className="mt-1 text-[12px] text-[#86868b]">
              智能体在日常核验中自动从你的票据提炼报销习惯，你只需点「采纳」即可全批次实时生效，无需手动填表。
            </p>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => {
              setDismissed(new Set());
              void fetchSuggestions();
            }}
            className="apple-ease inline-flex items-center gap-1.5 rounded-full border border-black/[0.08] bg-[#f5f5f7] px-3.5 py-1.5 text-[12px] font-medium text-[#1d1d1f] hover:bg-black/[0.07] active:scale-[0.98] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            从历史票据发现习惯
          </button>
        </div>

        {visibleSuggestions.length > 0 && (
          <section className="space-y-2.5">
            <h3 className="px-1 text-[12px] font-semibold tracking-wide text-[#6e6e73]">
              待审批的智能提炼建议（点击即可生效，也可微调文字）
            </h3>
            {visibleSuggestions.map((item) => (
              <SuggestionCard
                key={item.key}
                item={item}
                onApprove={handleApprove}
                onDismiss={(k) => setDismissed((prev) => new Set(prev).add(k))}
              />
            ))}
          </section>
        )}

        <section className="apple-surface overflow-hidden rounded-[20px] border border-black/[0.06]">
          <div className="border-b border-black/[0.05] bg-[#fbfbfd] px-5 py-3">
            <h3 className="text-[13px] font-semibold text-[#1d1d1f]">已生效规则</h3>
          </div>
          {memories.length === 0 ? (
            <div className="px-5 py-8 text-center text-[12.5px] text-[#86868b]">
              暂无已生效规则。点击上方建议的「采纳生效」，或在工作台正常核验几张票据后系统会自动提炼。
            </div>
          ) : (
            <div className="divide-y divide-black/[0.05]">
              {memories.map((item) => (
                <div
                  key={item.key}
                  className="group flex items-center justify-between gap-4 px-5 py-3.5 text-[12.5px]"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <BookMarked className="h-3.5 w-3.5 shrink-0 text-[#5856d6]" />
                      <span className="font-medium text-[#1d1d1f]">
                        {ALL_RULE_LABELS[item.key] ?? item.key}
                      </span>
                      <span className="apple-num text-[11px] text-[#86868b]">
                        {item.updated_at.slice(0, 10)}
                      </span>
                    </div>
                    {editingKey === item.key ? (
                      <div className="mt-2 flex items-center gap-2">
                        <input
                          value={editingVal}
                          onChange={(e) => setEditingVal(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") void handleSaveEdit(item.key);
                          }}
                          className="flex-1 rounded-xl border border-[#0071e3] bg-white px-3 py-1 text-[12.5px] outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => void handleSaveEdit(item.key)}
                          className="rounded-full bg-[#0071e3] px-3 py-1 text-[11.5px] font-medium text-white"
                        >
                          保存
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingKey(null)}
                          className="rounded-full px-2.5 py-1 text-[11.5px] text-[#6e6e73] hover:bg-black/[0.05]"
                        >
                          取消
                        </button>
                      </div>
                    ) : (
                      <p className="mt-1 text-[12.5px] leading-relaxed text-[#424245]">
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
                        className="rounded-full px-2.5 py-1 text-[11.5px] font-medium text-[#424245] hover:bg-black/[0.06]"
                      >
                        微调
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteMemoryRule(item.key)}
                        title="停用并删除"
                        className="rounded-full p-1.5 text-[#86868b] hover:bg-[#ff3b30]/10 hover:text-[#d70015]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        <div className="flex items-center gap-2 rounded-[20px] border border-black/[0.06] bg-white px-4 py-3">
          <input
            value={quickRule}
            onChange={(e) => setQuickRule(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void handleQuickAdd();
            }}
            placeholder="兜底补充：用一句话交代一条个人规则（如：工作日 21 点后从公司打车回家算加班打车）…"
            className="flex-1 bg-transparent text-[12.5px] text-[#1d1d1f] outline-none placeholder:text-[#86868b]"
          />
          <button
            type="button"
            disabled={!quickRule.trim()}
            onClick={() => void handleQuickAdd()}
            className="apple-ease inline-flex shrink-0 items-center gap-1 rounded-full bg-[#1d1d1f] px-3.5 py-1.5 text-[11.5px] font-medium text-white hover:bg-[#0071e3] active:scale-[0.98] disabled:opacity-35"
          >
            <Plus className="h-3.5 w-3.5" />
            补充
          </button>
        </div>
      </div>
    </div>
  );
}
