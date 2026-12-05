import { ShieldCheck } from "lucide-react";
import { useState } from "react";
import type { AgUiCard, CardAction } from "../../types/agui";

interface ApprovalItem {
  id: string;
  title: string;
  amountYuan: string;
}

interface Props {
  card: AgUiCard;
  onAction: (action: CardAction, label: string) => void;
}

export function ApprovalConfirmCard({ card, onAction }: Props) {
  const items = Array.isArray(card.payload.items) ? (card.payload.items as ApprovalItem[]) : [];
  const [selectedIds, setSelectedIds] = useState<string[]>(items.map((i) => i.id));
  const [armed, setArmed] = useState(false);

  const toggle = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    setArmed(false);
  };

  return (
    <div className="rounded-xl border border-slate-300 bg-white p-3.5 shadow-xs">
      <div className="flex items-center justify-between text-sm font-semibold text-slate-900">
        <span className="inline-flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-blue-600" />
          {card.title}
        </span>
        <span className="font-mono text-blue-700">¥{String(card.payload.totalYuan ?? "0.00")}</span>
      </div>

      <div className="mt-2.5 space-y-1.5">
        {items.map((item) => (
          <label
            key={item.id}
            className="flex cursor-pointer items-center justify-between rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs"
          >
            <span className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={selectedIds.includes(item.id)}
                onChange={() => toggle(item.id)}
              />
              <span>{item.title}</span>
            </span>
            <span className="font-mono text-slate-700">¥{item.amountYuan}</span>
          </label>
        ))}
      </div>

      <div className="mt-3 flex gap-2">
        {!armed ? (
          <button
            type="button"
            disabled={selectedIds.length === 0}
            onClick={() => setArmed(true)}
            className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-40"
          >
            提交已选 {selectedIds.length} 笔审批
          </button>
        ) : (
          <button
            type="button"
            onClick={() =>
              onAction(
                { card_id: card.card_id, action: "approve_submit", payload: { selectedIds } },
                `已确认提交 ${selectedIds.length} 笔审批`,
              )
            }
            className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-700"
          >
            再次点击确认提交（不可撤销）
          </button>
        )}
      </div>
    </div>
  );
}
