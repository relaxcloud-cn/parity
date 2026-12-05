import { Tag } from "lucide-react";
import { useState } from "react";
import type { AgUiCard, CardAction, InvoiceCategory } from "../../types/agui";

interface Props {
  card: AgUiCard;
  onAction: (action: CardAction, label: string) => void;
}

const CATEGORIES: { value: InvoiceCategory; label: string }[] = [
  { value: "daily", label: "日常费用" },
  { value: "travel", label: "差旅费用" },
  { value: "entertainment", label: "业务招待费" },
];

export function ClassifyConfirmCard({ card, onAction }: Props) {
  const invoiceId = String(card.payload.invoiceId ?? "");
  const initialCat = (card.payload.suggestedCategory as InvoiceCategory | undefined) ?? "daily";
  const [category, setCategory] = useState<InvoiceCategory>(initialCat);
  const [location, setLocation] = useState("示例餐饮场所");
  const [purpose, setPurpose] = useState("项目商务洽谈招待");

  const label = CATEGORIES.find((c) => c.value === category)?.label ?? "已确认";

  return (
    <div className="rounded-[16px] border border-black/[0.07] bg-white p-4 shadow-[0_1px_3px_rgba(0,0,0,0.03)]">
      <div className="flex items-center justify-between text-[13px] font-semibold text-[#1d1d1f]">
        <span className="inline-flex items-center gap-2">
          <Tag className="h-4 w-4 text-[#0071e3]" />
          {card.title}
        </span>
        <span className="apple-num text-[#1d1d1f]">¥{String(card.payload.amountYuan ?? "0")}</span>
      </div>

      <p className="apple-num mt-1 text-[11.5px] text-[#86868b]">
        {String(card.payload.date ?? "")} · {String(card.payload.vendor ?? "")}
      </p>

      <div className="mt-3 grid grid-cols-3 rounded-[11px] bg-black/[0.05] p-0.5">
        {CATEGORIES.map((item) => (
          <button
            key={item.value}
            type="button"
            onClick={() => setCategory(item.value)}
            className={`apple-ease rounded-[9px] py-1.5 text-[11.5px] font-medium ${
              category === item.value
                ? "bg-white text-[#1d1d1f] shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
                : "text-[#6e6e73] hover:text-[#1d1d1f]"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {category === "entertainment" && (
        <div className="mt-3 grid grid-cols-2 gap-2">
          <input
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            placeholder="招待地点"
            className="rounded-xl border border-black/[0.09] bg-[#f5f5f7]/70 px-3 py-2 text-[12px] text-[#1d1d1f] outline-none focus:border-[#0071e3]/50 focus:bg-white"
          />
          <input
            value={purpose}
            onChange={(e) => setPurpose(e.target.value)}
            placeholder="招待事由"
            className="rounded-xl border border-black/[0.09] bg-[#f5f5f7]/70 px-3 py-2 text-[12px] text-[#1d1d1f] outline-none focus:border-[#0071e3]/50 focus:bg-white"
          />
        </div>
      )}

      <div className="mt-3.5 flex gap-2">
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
          className="apple-ease rounded-full bg-[#0071e3] px-4 py-1.5 text-[12px] font-medium text-white hover:bg-[#0077ed] active:scale-[0.98]"
        >
          确认归类并入账
        </button>
      </div>
    </div>
  );
}
