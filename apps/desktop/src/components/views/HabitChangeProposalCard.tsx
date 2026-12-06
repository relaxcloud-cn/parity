import { Check, CheckCircle2, Pencil, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { labelForHabitKey } from "../../lib/ruleTemplates";
import type { AgUiCard } from "../../types/agui";

export interface ProposedHabitChange {
  op: "upsert" | "delete" | "dismiss_suggestion";
  key: string;
  label?: string;
  content?: string;
  reason?: string;
}

interface HabitChangeProposalCardProps {
  card: AgUiCard;
  resolvedLabel?: string | undefined;
  draftOverrides?: Record<string, string> | undefined;
  onDraftChange?: ((key: string, content: string) => void) | undefined;
  onApply: (cardId: string, selected: ProposedHabitChange[]) => Promise<void>;
  onCancel: (cardId: string) => void;
  onSelectionChange?: (selected: ProposedHabitChange[]) => void;
}

function parseChanges(card: AgUiCard): ProposedHabitChange[] {
  const raw = card.payload.changes;
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is ProposedHabitChange => {
    if (!item || typeof item !== "object") return false;
    const rec = item as Record<string, unknown>;
    return typeof rec.op === "string" && typeof rec.key === "string";
  });
}

function opBadge(op: ProposedHabitChange["op"]) {
  if (op === "delete") {
    return { text: "删除", cls: "bg-[#ff3b30]/10 text-[#d70015]" };
  }
  if (op === "dismiss_suggestion") {
    return { text: "忽略建议", cls: "bg-black/[0.06] text-[#6e6e73]" };
  }
  return { text: "新增 / 更新", cls: "bg-[#0071e3]/10 text-[#0071e3]" };
}

export function HabitChangeProposalCard({
  card,
  resolvedLabel,
  draftOverrides,
  onDraftChange,
  onApply,
  onCancel,
  onSelectionChange,
}: HabitChangeProposalCardProps) {
  const changes = useMemo(() => parseChanges(card), [card]);
  const summary =
    typeof card.payload.summary === "string" ? card.payload.summary : "请确认以下报销习惯调整";
  const [selectedIdx, setSelectedIdx] = useState<Set<number>>(
    () => new Set(changes.map((_, idx) => idx)),
  );
  const [drafts, setDrafts] = useState<Record<number, string>>(() =>
    Object.fromEntries(changes.map((c, idx) => [idx, c.content ?? ""])),
  );
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const chosen = useMemo(
    () =>
      changes
        .map((item, idx) => {
          if (item.op !== "upsert") return item;
          const external = draftOverrides?.[item.key];
          const edited = typeof external === "string" ? external : drafts[idx];
          return typeof edited === "string" ? { ...item, content: edited } : item;
        })
        .filter((_, idx) => selectedIdx.has(idx)),
    [changes, draftOverrides, drafts, selectedIdx],
  );

  useEffect(() => {
    if (!onSelectionChange) return;
    if (resolvedLabel) {
      onSelectionChange([]);
      return;
    }
    onSelectionChange(chosen);
  }, [chosen, onSelectionChange, resolvedLabel]);

  if (resolvedLabel) {
    return (
      <div className="inline-flex items-center gap-1.5 rounded-xl border border-black/[0.06] bg-[#f5f5f7] px-3 py-2 text-[11.5px] text-[#6e6e73]">
        <CheckCircle2 className="h-3.5 w-3.5 text-[#1d7a36]" />
        <span>{resolvedLabel}</span>
      </div>
    );
  }

  const toggle = (idx: number) => {
    setSelectedIdx((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const handleConfirm = async () => {
    if (chosen.length === 0) {
      onCancel(card.card_id);
      return;
    }
    setBusy(true);
    try {
      await onApply(card.card_id, chosen);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-2xl border border-[#0071e3]/22 bg-[#f7faff] p-3.5 shadow-[0_1px_6px_rgba(0,113,227,0.06)]">
      <div className="text-[12.5px] font-semibold text-[#1d1d1f]">{card.title}</div>
      <div className="mt-0.5 text-[11.5px] text-[#6e6e73]">{summary}</div>

      <div className="mt-3 space-y-2">
        {changes.map((item, idx) => {
          const checked = selectedIdx.has(idx);
          const badge = opBadge(item.op);
          const title = item.label?.trim() || labelForHabitKey(item.key);
          const externalText = draftOverrides?.[item.key];
          const currentText =
            typeof externalText === "string" ? externalText : (drafts[idx] ?? item.content ?? "");
          const isEditing = editingIdx === idx;
          return (
            <div
              key={`${item.op}_${item.key}_${idx}`}
              className={`flex items-start gap-2.5 rounded-xl border px-3 py-2.5 text-[12px] transition ${
                checked
                  ? "border-[#0071e3]/30 bg-white"
                  : "border-black/[0.06] bg-white/50 opacity-60"
              }`}
            >
              <input
                type="checkbox"
                checked={checked}
                onChange={() => toggle(idx)}
                className="mt-0.5 h-3.5 w-3.5 shrink-0 cursor-pointer accent-[#0071e3]"
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${badge.cls}`}
                    >
                      {badge.text}
                    </span>
                    <span className="font-medium text-[#1d1d1f]">{title}</span>
                  </div>
                  {item.op === "upsert" && (
                    <button
                      type="button"
                      onClick={() => setEditingIdx(isEditing ? null : idx)}
                      className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#0071e3]"
                    >
                      <Pencil className="h-3 w-3" />
                      {isEditing ? "完成" : "编辑"}
                    </button>
                  )}
                </div>

                {item.op === "upsert" && isEditing ? (
                  <textarea
                    rows={3}
                    value={currentText}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDrafts((prev) => ({
                        ...prev,
                        [idx]: val,
                      }));
                      onDraftChange?.(item.key, val);
                    }}
                    className="mt-1.5 w-full resize-y rounded-lg border border-[#0071e3]/50 bg-[#fbfdff] px-2.5 py-1.5 text-[12px] leading-relaxed text-[#1d1d1f] outline-none focus:border-[#0071e3]"
                  />
                ) : (
                  currentText && (
                    <p className="mt-1 leading-relaxed text-[#424245]">{currentText}</p>
                  )
                )}

                {item.reason && (
                  <p className="mt-0.5 text-[11px] text-[#86868b]">原因：{item.reason}</p>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-3 flex items-center justify-end gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => onCancel(card.card_id)}
          className="apple-ease inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11.5px] font-medium text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f]"
        >
          <X className="h-3.5 w-3.5" />
          暂不应用
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleConfirm()}
          className="apple-ease inline-flex items-center gap-1 rounded-full bg-[#0071e3] px-3.5 py-1.5 text-[11.5px] font-medium text-white hover:bg-[#0077ed] active:scale-[0.98] disabled:opacity-45"
        >
          <Check className="h-3.5 w-3.5" />
          {chosen.length > 0 ? `确认应用（${chosen.length} 项）` : "取消"}
        </button>
      </div>
    </div>
  );
}
