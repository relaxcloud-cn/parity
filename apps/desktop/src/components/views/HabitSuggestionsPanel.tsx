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
    <div className="rounded-xl border border-accent/15 bg-surface px-4 py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-[12.5px] font-semibold text-primary">{item.label}</span>
        <span className="text-[11px] text-secondary">{item.evidence}</span>
      </div>

      {editing ? (
        <textarea
          rows={2}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          className="mt-2 w-full resize-y rounded-lg border border-accent bg-card px-3 py-2 text-[12.5px] leading-relaxed text-primary outline-none focus:border-accent"
        />
      ) : (
        <p className="mt-1.5 text-[12.5px] leading-relaxed text-secondary">{draft}</p>
      )}

      <div className="mt-2.5 flex items-center gap-2">
        <button
          type="button"
          disabled={busy || !draft.trim()}
          onClick={() => void commit()}
          className="transition-colors inline-flex items-center gap-1 rounded-full bg-accent-bg px-3 py-1 text-[11px] font-medium text-white hover:bg-accent-bg active:scale-[0.98] disabled:opacity-45"
        >
          <Check className="h-3 w-3" />
          采纳习惯
        </button>
        <button
          type="button"
          onClick={() => setEditing((v) => !v)}
          className="transition-colors inline-flex items-center gap-1 rounded-full border border-border bg-card px-2.5 py-1 text-[11px] font-medium text-secondary hover:bg-muted hover:text-primary"
        >
          <Pencil className="h-2.5 w-2.5" />
          {editing ? "完成" : "微调"}
        </button>
        <button
          type="button"
          onClick={() => onIgnore(item.key)}
          className="transition-colors rounded-full px-2.5 py-1 text-[11px] text-secondary hover:bg-muted hover:text-secondary"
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
    <section className="rounded-[18px] border border-accent/18 bg-accent-muted/85 p-3.5">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          className="flex items-center gap-2 text-left text-[12.5px] font-semibold text-primary"
        >
          <Sparkles className={`h-3.5 w-3.5 text-accent ${discovering ? "animate-pulse" : ""}`} />
          <span>
            {discovering && suggestions.length === 0
              ? "正在从历史票据中分析报销习惯…"
              : `待确认建议（${suggestions.length} 条）`}
          </span>
          {suggestions.length > 0 &&
            (collapsed ? (
              <ChevronDown className="h-3.5 w-3.5 text-secondary" />
            ) : (
              <ChevronUp className="h-3.5 w-3.5 text-secondary" />
            ))}
        </button>

        {suggestions.length > 1 && !collapsed && (
          <button
            type="button"
            disabled={acceptingAll}
            onClick={() => void handleAll()}
            className="transition-colors inline-flex items-center gap-1 rounded-full bg-accent-muted px-2.5 py-1 text-[11px] font-medium text-accent hover:bg-accent-bg/20 disabled:opacity-45"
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
