import { Check, CheckCheck, ChevronDown, ChevronUp, Pencil, Sparkles } from "lucide-react";
import { useState } from "react";
import type { HabitSuggestionItem } from "./HabitCoachChat";

interface PanelProps {
  suggestions: HabitSuggestionItem[];
  discovering: boolean;
  onRemember: (key: string, content: string) => Promise<void>;
  onRememberAll: () => Promise<void>;
  onIgnore: (key: string) => void;
}

function DiscoveryNote({
  item,
  onRemember,
  onIgnore,
}: {
  item: HabitSuggestionItem;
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
    <div className="rounded-xl border border-[#0071e3]/15 bg-white/90 px-4 py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-[12.5px] font-semibold text-[#1d1d1f]">{item.label}</span>
        <span className="text-[11px] text-[#86868b]">{item.evidence}</span>
      </div>

      {editing ? (
        <textarea
          rows={2}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          className="mt-2 w-full resize-y rounded-lg border border-[#0071e3]/50 bg-white px-3 py-2 text-[12.5px] leading-relaxed text-[#1d1d1f] outline-none focus:border-[#0071e3]"
        />
      ) : (
        <p className="mt-1.5 text-[12.5px] leading-relaxed text-[#424245]">{draft}</p>
      )}

      <div className="mt-2.5 flex items-center gap-2">
        <button
          type="button"
          disabled={busy || !draft.trim()}
          onClick={() => void commit()}
          className="apple-ease inline-flex items-center gap-1 rounded-full bg-[#0071e3] px-3 py-1 text-[11px] font-medium text-white hover:bg-[#0077ed] active:scale-[0.98] disabled:opacity-45"
        >
          <Check className="h-3 w-3" />
          采纳习惯
        </button>
        <button
          type="button"
          onClick={() => setEditing((v) => !v)}
          className="apple-ease inline-flex items-center gap-1 rounded-full border border-black/[0.08] bg-white px-2.5 py-1 text-[11px] font-medium text-[#424245] hover:bg-black/[0.04] hover:text-[#1d1d1f]"
        >
          <Pencil className="h-2.5 w-2.5" />
          {editing ? "完成" : "微调"}
        </button>
        <button
          type="button"
          onClick={() => onIgnore(item.key)}
          className="apple-ease rounded-full px-2.5 py-1 text-[11px] text-[#86868b] hover:bg-black/[0.04] hover:text-[#424245]"
        >
          忽略
        </button>
      </div>
    </div>
  );
}

export function HabitSuggestionsPanel({
  suggestions,
  discovering,
  onRemember,
  onRememberAll,
  onIgnore,
}: PanelProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [acceptingAll, setAcceptingAll] = useState(false);

  if (!discovering && suggestions.length === 0) {
    return null;
  }

  const handleAll = async () => {
    setAcceptingAll(true);
    try {
      await onRememberAll();
    } finally {
      setAcceptingAll(false);
    }
  };

  return (
    <section className="rounded-[18px] border border-[#0071e3]/18 bg-[#f4f8ff]/85 p-3.5">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          className="flex items-center gap-2 text-left text-[12.5px] font-semibold text-[#1d1d1f]"
        >
          <Sparkles
            className={`h-3.5 w-3.5 text-[#0071e3] ${discovering ? "animate-pulse" : ""}`}
          />
          <span>
            {discovering && suggestions.length === 0
              ? "正在从历史票据中分析报销习惯…"
              : `待确认建议（${suggestions.length} 条）`}
          </span>
          {suggestions.length > 0 &&
            (collapsed ? (
              <ChevronDown className="h-3.5 w-3.5 text-[#86868b]" />
            ) : (
              <ChevronUp className="h-3.5 w-3.5 text-[#86868b]" />
            ))}
        </button>

        {suggestions.length > 1 && !collapsed && (
          <button
            type="button"
            disabled={acceptingAll}
            onClick={() => void handleAll()}
            className="apple-ease inline-flex items-center gap-1 rounded-full bg-[#0071e3]/12 px-2.5 py-1 text-[11px] font-medium text-[#0071e3] hover:bg-[#0071e3]/20 disabled:opacity-45"
          >
            <CheckCheck className="h-3 w-3" />
            全部采纳
          </button>
        )}
      </div>

      {!collapsed && suggestions.length > 0 && (
        <div className="mt-2.5 space-y-2">
          {suggestions.map((item) => (
            <DiscoveryNote key={item.key} item={item} onRemember={onRemember} onIgnore={onIgnore} />
          ))}
        </div>
      )}
    </section>
  );
}
