import { ShieldCheck } from "lucide-react";
import { useMemo, useState } from "react";
import type { AgUiCard, CardAction } from "../../types/agui";

interface NormalizedApprovalItem {
  id: string;
  title: string;
  amountYuan: string;
}

interface Props {
  card: AgUiCard;
  onAction: (action: CardAction, label: string) => void;
}

function readStr(obj: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === "string" && val.trim().length > 0) return val.trim();
    if (typeof val === "number" && Number.isFinite(val)) return String(val);
  }
  return "";
}

function formatAmount(obj: Record<string, unknown>): string {
  const cents = obj.amountCents ?? obj.amount_cents;
  if (typeof cents === "number" && Number.isInteger(cents)) {
    const sign = cents < 0 ? "-" : "";
    const abs = Math.abs(cents);
    return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
  }
  const raw = readStr(obj, ["amountYuan", "amount_yuan", "amount"]);
  return raw ? raw.replace(/^[¥￥]/, "") : "0.00";
}

function normalizeItems(payload: Record<string, unknown>): NormalizedApprovalItem[] {
  const rawList = Array.isArray(payload.items)
    ? payload.items
    : Array.isArray(payload.invoices)
      ? payload.invoices
      : [];

  return rawList.map((entry, idx) => {
    if (!entry || typeof entry !== "object") {
      return { id: `item_${idx}`, title: String(entry ?? `票据 #${idx + 1}`), amountYuan: "0.00" };
    }
    const obj = entry as Record<string, unknown>;
    const id = readStr(obj, ["id", "invoiceId", "invoice_id"]) || `item_${idx}`;
    const directTitle = readStr(obj, ["title", "summary", "label", "name"]);
    const fallbackTitle = [
      readStr(obj, ["serviceDate", "service_date", "date"]),
      readStr(obj, ["vendor", "seller_name", "sellerName"]),
      readStr(obj, ["description"]),
    ]
      .filter(Boolean)
      .join(" · ");
    return {
      id,
      title: directTitle || fallbackTitle || `报销票据 #${idx + 1}`,
      amountYuan: formatAmount(obj),
    };
  });
}

function resolveTotalYuan(payload: Record<string, unknown>): string {
  const cents = payload.totalCents ?? payload.total_cents ?? payload.total_amount_cents;
  if (typeof cents === "number" && Number.isInteger(cents)) {
    const sign = cents < 0 ? "-" : "";
    const abs = Math.abs(cents);
    return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
  }
  const raw = readStr(payload, ["totalYuan", "total_yuan", "totalAmountYuan", "total_amount"]);
  return raw ? raw.replace(/^[¥￥]/, "") : "0.00";
}

export function ApprovalConfirmCard({ card, onAction }: Props) {
  const items = useMemo(() => normalizeItems(card.payload), [card.payload]);
  const totalYuan = useMemo(() => resolveTotalYuan(card.payload), [card.payload]);
  const [selectedIds, setSelectedIds] = useState<string[]>(() => items.map((i) => i.id));
  const [armed, setArmed] = useState(false);

  const toggle = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    setArmed(false);
  };

  return (
    <div className="rounded-[16px] border border-black/[0.08] bg-white p-4 shadow-[0_1px_3px_rgba(0,0,0,0.03)]">
      <div className="flex items-center justify-between text-[13px] font-semibold text-[#1d1d1f]">
        <span className="inline-flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-[#0071e3]" />
          {card.title}
        </span>
        <span className="apple-num text-[#1d1d1f]">¥{totalYuan}</span>
      </div>

      <div className="mt-3 divide-y divide-black/[0.05] rounded-xl bg-[#f5f5f7]/80 px-3 py-1">
        {items.map((item) => (
          <label
            key={item.id}
            className="flex cursor-pointer items-center justify-between gap-3 py-2 text-[12px]"
          >
            <span className="inline-flex min-w-0 items-center gap-2.5 text-[#1d1d1f]">
              <input
                type="checkbox"
                checked={selectedIds.includes(item.id)}
                onChange={() => toggle(item.id)}
                className="shrink-0 accent-[#0071e3]"
              />
              <span className="truncate">{item.title}</span>
            </span>
            <span className="apple-num shrink-0 font-medium text-[#424245]">
              ¥{item.amountYuan}
            </span>
          </label>
        ))}
      </div>

      <div className="mt-3.5 flex gap-2">
        {!armed ? (
          <button
            type="button"
            disabled={selectedIds.length === 0}
            onClick={() => setArmed(true)}
            className="apple-ease rounded-full bg-[#0071e3] px-4 py-1.5 text-[12px] font-medium text-white hover:bg-[#0077ed] active:scale-[0.98] disabled:opacity-40"
          >
            提交已选 {selectedIds.length} 笔报销审批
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
            className="apple-ease rounded-full bg-[#d70015] px-4 py-1.5 text-[12px] font-medium text-white hover:bg-[#b80012] active:scale-[0.98]"
          >
            再次点击确认提交（提交后不可撤销）
          </button>
        )}
      </div>
    </div>
  );
}
