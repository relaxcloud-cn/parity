import { Eye, Tag } from "lucide-react";
import { useState } from "react";
import { extractClassifyItems } from "../../lib/cardParsers";
import { useWorkbenchStore } from "../../lib/useWorkbenchStore";
import type { AgUiCard, CardAction, InvoiceCategory } from "../../types/agui";

interface Props {
  card: AgUiCard;
  onAction: (action: CardAction, label: string) => void;
  onInspectInvoice?: (id: string) => void;
}

const CATEGORIES: { value: InvoiceCategory; label: string }[] = [
  { value: "daily", label: "日常费用" },
  { value: "travel", label: "差旅费用" },
  { value: "entertainment", label: "业务招待" },
];

export function ClassifyConfirmCard({ card, onAction, onInspectInvoice }: Props) {
  const invoices = useWorkbenchStore((s) => s.invoices);
  const openOriginalPreview = useWorkbenchStore((s) => s.openOriginalPreview);
  const items = extractClassifyItems(card, invoices);
  const inspect = (id: string) => {
    if (id) {
      onInspectInvoice?.(id);
      openOriginalPreview([id]);
    }
  };
  const isBatch = items.length > 1;
  const [selected, setSelected] = useState<Record<string, InvoiceCategory>>(() =>
    Object.fromEntries(items.map((it) => [it.key, it.suggested])),
  );
  const [projects, setProjects] = useState<Record<string, string>>(() =>
    Object.fromEntries(items.map((it) => [it.key, it.projectName])),
  );
  const [ent, setEnt] = useState({ location: "", purpose: "" });
  const single = items[0];
  const singleCat = single ? (selected[single.key] ?? "daily") : "daily";
  const singleLabel = CATEGORIES.find((c) => c.value === singleCat)?.label ?? "已确认";
  const submitSingle = () =>
    single &&
    onAction(
      {
        card_id: card.card_id,
        action: "confirm_classify",
        payload: { invoiceId: single.invoiceId, category: singleCat, ...ent },
      },
      `已归入${singleLabel}`,
    );
  const submitBatch = () => {
    const resolved = items.map((it) => {
      const proj = (projects[it.key] ?? "").trim();
      return {
        invoiceId: it.invoiceId,
        category: selected[it.key] ?? "daily",
        ...(proj ? { projectName: proj } : {}),
      };
    });
    onAction(
      { card_id: card.card_id, action: "confirm_classify_batch", payload: { items: resolved } },
      `已批量归类 ${items.length} 笔票据`,
    );
  };

  return (
    <div className="rounded-[16px] border border-black/[0.07] bg-white p-4 shadow-[0_1px_3px_rgba(0,0,0,0.03)]">
      <div className="flex items-center justify-between text-[13px] font-semibold text-[#1d1d1f]">
        <span className="inline-flex items-center gap-2">
          <Tag className="h-4 w-4 text-[#0071e3]" />
          {card.title}
        </span>
        {isBatch ? (
          <span className="rounded-full bg-[#0071e3]/10 px-2 py-0.5 text-[10.5px] font-medium text-[#0071e3]">
            共 {items.length} 笔
          </span>
        ) : (
          <span className="apple-num text-[#1d1d1f]">¥{single?.amountYuan ?? "0"}</span>
        )}
      </div>

      {!isBatch && single ? (
        <>
          <p className="apple-num mt-1 text-[11.5px] text-[#86868b]">
            {single.date} · {single.vendor}
          </p>
          <div className="mt-3 grid grid-cols-3 rounded-[11px] bg-black/[0.05] p-0.5">
            {CATEGORIES.map((c) => (
              <button
                key={c.value}
                type="button"
                onClick={() => setSelected({ [single.key]: c.value })}
                className={`apple-ease rounded-[9px] py-1.5 text-[11.5px] font-medium ${
                  singleCat === c.value ? "bg-white text-[#1d1d1f] shadow-xs" : "text-[#6e6e73]"
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>
          {singleCat === "entertainment" && (
            <div className="mt-3 grid grid-cols-2 gap-2">
              <input
                value={ent.location}
                onChange={(e) => setEnt((p) => ({ ...p, location: e.target.value }))}
                placeholder="招待地点"
                className="rounded-xl border border-black/[0.09] bg-[#f5f5f7]/70 px-3 py-2 text-[12px] outline-none focus:border-[#0071e3]/50 focus:bg-white"
              />
              <input
                value={ent.purpose}
                onChange={(e) => setEnt((p) => ({ ...p, purpose: e.target.value }))}
                placeholder="招待事由"
                className="rounded-xl border border-black/[0.09] bg-[#f5f5f7]/70 px-3 py-2 text-[12px] outline-none focus:border-[#0071e3]/50 focus:bg-white"
              />
            </div>
          )}
          <div className="mt-3.5">
            <button
              type="button"
              onClick={submitSingle}
              className="apple-ease rounded-full bg-[#0071e3] px-4 py-1.5 text-[12px] font-medium text-white hover:bg-[#0077ed]"
            >
              确认归类并入账
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="mt-3 divide-y divide-black/[0.05] rounded-xl border border-black/[0.06] bg-[#fbfbfd]">
            {items.map((it) => {
              const cat = selected[it.key] ?? "daily";
              return (
                <div key={it.key} className="space-y-1.5 px-3 py-2.5 text-[12px]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => it.invoiceId && onInspectInvoice?.(it.invoiceId)}
                        className="truncate text-left font-medium text-[#1d1d1f] hover:text-[#0071e3]"
                      >
                        {it.vendor}
                      </button>
                      <span className="apple-num shrink-0 font-semibold text-[#1d1d1f]">
                        ¥{it.amountYuan}
                      </span>
                      {it.invoiceId && (
                        <button
                          type="button"
                          onClick={() => inspect(it.invoiceId)}
                          className="inline-flex shrink-0 items-center gap-0.5 text-[10.5px] font-medium text-[#0071e3] hover:underline"
                        >
                          <Eye className="h-3 w-3" />
                          原件
                        </button>
                      )}
                    </div>
                    <div className="flex shrink-0 rounded-full bg-black/[0.06] p-0.5 text-[10.5px]">
                      {CATEGORIES.map((c) => (
                        <button
                          key={c.value}
                          type="button"
                          onClick={() => setSelected((p) => ({ ...p, [it.key]: c.value }))}
                          className={`rounded-full px-2.5 py-0.5 font-medium ${cat === c.value ? "bg-white text-[#0071e3] shadow-xs" : "text-[#6e6e73]"}`}
                        >
                          {c.label.replace("费用", "")}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="apple-num leading-relaxed text-[11px] text-[#6e6e73]">
                    {it.date}
                    {it.description ? ` · ${it.description}` : ""}
                  </div>
                  {cat === "travel" && (
                    <input
                      value={projects[it.key] ?? ""}
                      onChange={(e) => setProjects((p) => ({ ...p, [it.key]: e.target.value }))}
                      placeholder="归属项目（差旅必填，如：XX项目）"
                      className="w-full rounded-lg border border-black/[0.08] bg-white px-2.5 py-1 text-[11px] text-[#1d1d1f] outline-none focus:border-[#0071e3]"
                    />
                  )}
                </div>
              );
            })}
          </div>
          <div className="mt-3.5">
            <button
              type="button"
              onClick={submitBatch}
              className="apple-ease rounded-full bg-[#0071e3] px-4 py-1.5 text-[12px] font-medium text-white hover:bg-[#0077ed]"
            >
              确认归类并入账（{items.length} 笔）
            </button>
          </div>
        </>
      )}
    </div>
  );
}
