import { Check, CheckCheck, Pencil, Sparkles } from "lucide-react";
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

export function HabitSuggestionsPanel({
  suggestions,
  discovering,
  onRemember,
  onRememberAll,
  onIgnore,
}: PanelProps) {
  const [acceptingAll, setAcceptingAll] = useState(false);

  const handleAll = async () => {
    setAcceptingAll(true);
    try {
      await onRememberAll();
    } finally {
      setAcceptingAll(false);
    }
  };

  return (
    <div className="space-y-3">
      {discovering && (
        <div className="flex items-center gap-2.5 rounded-2xl border border-[#0071e3]/15 bg-[#f7faff] px-5 py-3.5 text-[12.5px] text-[#424245]">
          <Sparkles className="h-4 w-4 shrink-0 animate-pulse text-[#0071e3]" />
          后台助理正在结合你的历史行程与公开企业地标提炼报销习惯，不影响正常使用…
        </div>
      )}

      {suggestions.length === 0 ? (
        !discovering && (
          <div className="apple-surface rounded-[20px] border border-dashed border-black/[0.08] px-6 py-12 text-center text-[12.5px] text-[#86868b]">
            <Sparkles className="mx-auto h-5 w-5 text-[#aeaeb2]" />
            <p className="mt-2 font-medium text-[#1d1d1f]">暂无新的待确认建议</p>
            <p className="mt-1 text-[12px]">
              点击右上角「重新提炼习惯」可随时从最新导入的票据中自动发现规律。
            </p>
          </div>
        )
      ) : (
        <>
          <div className="flex items-center justify-between px-1">
            <span className="text-[12px] font-medium text-[#6e6e73]">
              从历史票据发现了 {suggestions.length} 条待确认习惯
            </span>
            {suggestions.length > 1 && (
              <button
                type="button"
                disabled={acceptingAll}
                onClick={() => void handleAll()}
                className="apple-ease inline-flex items-center gap-1 rounded-full bg-[#0071e3]/10 px-3 py-1 text-[11.5px] font-medium text-[#0071e3] hover:bg-[#0071e3]/18 disabled:opacity-45"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                全部记住
              </button>
            )}
          </div>
          {suggestions.map((item) => (
            <DiscoveryNote key={item.key} item={item} onRemember={onRemember} onIgnore={onIgnore} />
          ))}
        </>
      )}
    </div>
  );
}
