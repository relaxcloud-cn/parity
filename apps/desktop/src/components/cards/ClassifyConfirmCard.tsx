import { Tag } from "lucide-react";
import { useState } from "react";
import type { AgUiCard, CardAction, InvoiceCategory } from "../../types/agui";

interface Props {
  card: AgUiCard;
  onAction: (action: CardAction, label: string) => void;
}

const CATEGORIES: { value: InvoiceCategory; label: string }[] = [
  { value: "daily", label: "日常报销" },
  { value: "travel", label: "差旅报销" },
  { value: "entertainment", label: "招待费报销" },
];

export function ClassifyConfirmCard({ card, onAction }: Props) {
  const invoiceId = String(card.payload.invoiceId ?? "");
  const initialCat = (card.payload.suggestedCategory as InvoiceCategory | undefined) ?? "daily";
  const [category, setCategory] = useState<InvoiceCategory>(initialCat);
  const [location, setLocation] = useState("示例餐饮酒楼");
  const [purpose, setPurpose] = useState("项目需求沟通招待");

  const label = CATEGORIES.find((c) => c.value === category)?.label ?? "已确认";

  return (
    <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3.5 shadow-xs">
      <div className="flex items-center justify-between text-sm font-semibold text-indigo-950">
        <span className="inline-flex items-center gap-2">
          <Tag className="h-4 w-4 text-indigo-600" />
          {card.title}
        </span>
        <span className="font-mono text-indigo-700">¥{String(card.payload.amountYuan ?? "0")}</span>
      </div>

      <p className="mt-1 text-xs text-slate-600">
        {String(card.payload.date ?? "")} · {String(card.payload.vendor ?? "")}
      </p>

      <div className="mt-2.5 flex gap-1.5">
        {CATEGORIES.map((item) => (
          <button
            key={item.value}
            type="button"
            onClick={() => setCategory(item.value)}
            className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
              category === item.value
                ? "bg-indigo-600 text-white"
                : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {category === "entertainment" && (
        <div className="mt-2.5 grid grid-cols-2 gap-2">
          <input
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            placeholder="招待地址"
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-indigo-400"
          />
          <input
            value={purpose}
            onChange={(e) => setPurpose(e.target.value)}
            placeholder="招待目的"
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-indigo-400"
          />
        </div>
      )}

      <div className="mt-3 flex gap-2">
        <button
          type="button"
          onClick={() =>
            onAction(
              {
                card_id: card.card_id,
                action: "confirm_classify",
                payload: { invoiceId, category, location, purpose },
              },
              `已归入${label}`,
            )
          }
          className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700"
        >
          确认入账
        </button>
      </div>
    </div>
  );
}
