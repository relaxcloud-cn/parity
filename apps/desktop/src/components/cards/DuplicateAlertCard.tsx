import { AlertTriangle, Eye } from "lucide-react";
import { useState } from "react";
import { type DuplicateCardItem, extractDuplicateItems } from "../../lib/cardParsers";
import { useWorkbenchStore } from "../../lib/useWorkbenchStore";
import type { AgUiCard, CardAction } from "../../types/agui";

interface Props {
  card: AgUiCard;
  onAction: (action: CardAction, label: string) => void;
  onInspectInvoice: (id: string) => void;
}

type Decision = "skip_duplicate" | "keep_reimburse";

export function DuplicateAlertCard({ card, onAction, onInspectInvoice }: Props) {
  const openOriginalPreview = useWorkbenchStore((s) => s.openOriginalPreview);
  const items = extractDuplicateItems(card);
  const isBatch = items.length > 1;
  const [decisions, setDecisions] = useState<Record<string, Decision>>(() =>
    Object.fromEntries(items.map((it) => [it.key, "skip_duplicate" as Decision])),
  );

  const inspect = (it: DuplicateCardItem) => {
    if (it.inspectIds.length === 0) return;
    if (it.inspectIds[0]) onInspectInvoice(it.inspectIds[0]);
    openOriginalPreview(it.inspectIds);
  };

  const skipCount = items.filter(
    (it) => (decisions[it.key] ?? "skip_duplicate") === "skip_duplicate",
  ).length;
  const keepCount = items.length - skipCount;
  const setAll = (val: Decision) =>
    setDecisions(Object.fromEntries(items.map((it) => [it.key, val])));

  const submitBatch = () => {
    const rows = items.map((it) => ({
      invoiceId: it.invoiceId,
      decision: decisions[it.key] ?? "skip_duplicate",
    }));
    const skipIds = rows.filter((r) => r.decision === "skip_duplicate").map((r) => r.invoiceId);
    const keepIds = rows.filter((r) => r.decision === "keep_reimburse").map((r) => r.invoiceId);
    onAction(
      {
        card_id: card.card_id,
        action: "resolve_duplicates_batch",
        payload: { decisions: rows, skipIds, keepIds },
      },
      `已批量处理 ${items.length} 笔（排除 ${skipIds.length} / 保留 ${keepIds.length}）`,
    );
  };

  const first = items[0];
  const submitSingle = (action: Decision, label: string) =>
    onAction(
      { card_id: card.card_id, action, payload: { invoiceId: first?.invoiceId ?? "" } },
      label,
    );

  return (
    <div className="rounded-[16px] border border-[#ff9500]/25 bg-[#fffaf2] p-4 shadow-[0_1px_3px_rgba(0,0,0,0.03)]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 text-[13px] font-semibold text-[#1d1d1f]">
          <AlertTriangle className="h-4 w-4 shrink-0 text-[#ff9500]" />
          <span className="truncate">{card.title}</span>
        </div>
        <div className="flex items-center gap-1.5">
          {isBatch && (
            <>
              <button
                type="button"
                onClick={() => setAll("skip_duplicate")}
                className="rounded-full bg-black/[0.06] px-2.5 py-0.5 text-[10.5px] font-medium text-[#424245] hover:bg-black/[0.1]"
              >
                全排除
              </button>
              <button
                type="button"
                onClick={() => setAll("keep_reimburse")}
                className="rounded-full bg-white px-2.5 py-0.5 text-[10.5px] font-medium text-[#424245] ring-1 ring-black/[0.08] hover:bg-[#f5f5f7]"
              >
                全保留
              </button>
            </>
          )}
          <span className="shrink-0 rounded-full bg-[#ff9500]/12 px-2 py-0.5 text-[10.5px] font-medium text-[#b25000]">
            {isBatch ? `共 ${items.length} 笔` : "防重拦截"}
          </span>
        </div>
      </div>

      <div className="mt-3 space-y-2">
        {items.map((it) => {
          const dec = decisions[it.key] ?? "skip_duplicate";
          return (
            <div
              key={it.key}
              className="rounded-xl border border-black/[0.05] bg-white px-3.5 py-2.5 text-[11.5px] text-[#424245]"
            >
              {isBatch && (
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold text-[#1d1d1f]">{it.title}</span>
                  <div className="flex items-center gap-1.5">
                    {it.inspectIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => inspect(it)}
                        className="inline-flex items-center gap-1 rounded-full border border-black/[0.08] bg-white px-2 py-0.5 text-[10.5px] font-medium text-[#0071e3] hover:bg-[#0071e3]/[0.07]"
                      >
                        <Eye className="h-3 w-3" />
                        原件
                      </button>
                    )}
                    <div className="flex rounded-full bg-black/[0.05] p-0.5 text-[10.5px]">
                      <button
                        type="button"
                        onClick={() => setDecisions((p) => ({ ...p, [it.key]: "skip_duplicate" }))}
                        className={`rounded-full px-2.5 py-0.5 font-medium ${dec === "skip_duplicate" ? "bg-[#1d1d1f] text-white" : "text-[#6e6e73]"}`}
                      >
                        排除
                      </button>
                      <button
                        type="button"
                        onClick={() => setDecisions((p) => ({ ...p, [it.key]: "keep_reimburse" }))}
                        className={`rounded-full px-2.5 py-0.5 font-medium ${dec === "keep_reimburse" ? "bg-[#0071e3] text-white" : "text-[#6e6e73]"}`}
                      >
                        保留
                      </button>
                    </div>
                  </div>
                </div>
              )}
              <div className="space-y-1">
                <div className="flex items-baseline gap-2">
                  <span className="w-14 shrink-0 text-[#86868b]">当前票据</span>
                  <span className="apple-num text-[#1d1d1f]">{it.candidateLine}</span>
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="w-14 shrink-0 text-[#86868b]">历史已报</span>
                  <span className="min-w-0 flex-1 text-[#1d1d1f]">
                    <span className="mr-1.5 inline-block rounded-full bg-[#ff9500]/12 px-2 py-0.5 text-[10px] font-medium text-[#b25000]">
                      {it.matchedBadge}
                    </span>
                    {it.matchedTitle}
                  </span>
                </div>
                {it.matchedReason && <div className="text-[#b25000]">{it.matchedReason}</div>}
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {isBatch ? (
          <button
            type="button"
            onClick={submitBatch}
            className="apple-ease rounded-full bg-[#1d1d1f] px-4 py-1.5 text-[12px] font-medium text-white hover:bg-[#3a3a3c] active:scale-[0.98]"
          >
            确认处理这 {items.length} 笔（排除 {skipCount} / 保留 {keepCount}）
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={() => submitSingle("skip_duplicate", "已排除重复票据")}
              className="apple-ease rounded-full bg-[#1d1d1f] px-3.5 py-1.5 text-[12px] font-medium text-white hover:bg-[#3a3a3c]"
            >
              排除（已报销）
            </button>
            <button
              type="button"
              onClick={() => submitSingle("keep_reimburse", "已确认为可报销")}
              className="apple-ease rounded-full border border-black/[0.1] bg-white px-3.5 py-1.5 text-[12px] font-medium text-[#1d1d1f] hover:bg-[#f5f5f7]"
            >
              仍需报销
            </button>
            {first && first.inspectIds.length > 0 && (
              <button
                type="button"
                onClick={() => inspect(first)}
                className="apple-ease ml-auto inline-flex items-center gap-1 rounded-full border border-black/[0.08] bg-white px-3 py-1.5 text-[11.5px] font-medium text-[#0071e3] hover:bg-[#0071e3]/[0.07]"
              >
                <Eye className="h-3.5 w-3.5" />
                查看原件
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
