import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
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

function DecisionPill({ value, onChange }: { value: Decision; onChange: (v: Decision) => void }) {
  const opts: Array<{ v: Decision; label: string; activeCls: string }> = [
    {
      v: "skip_duplicate",
      label: "排除",
      activeCls: "bg-[var(--color-error-muted)] text-[var(--color-on-error-muted)] shadow-2xs",
    },
    { v: "keep_reimburse", label: "保留", activeCls: "bg-card text-primary shadow-2xs" },
  ];
  return (
    <div className="inline-flex shrink-0 items-center rounded-full border border-border bg-muted p-0.5 text-[11px] font-medium">
      {opts.map((o) => (
        <button
          key={o.v}
          type="button"
          onClick={() => onChange(o.v)}
          className={`rounded-full px-2.5 py-0.5 transition-colors ${
            value === o.v ? o.activeCls : "text-secondary hover:text-primary"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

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
    <div className="overflow-hidden rounded-lg border border-border bg-card shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/50 px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-warning" />
          <span className="truncate text-[12.5px] font-semibold text-primary">{card.title}</span>
        </div>
        {isBatch ? (
          <div className="flex items-center gap-1 text-[11px] text-secondary">
            <button
              type="button"
              onClick={() => setAll("skip_duplicate")}
              className={`rounded-full px-2 py-0.5 transition-colors hover:bg-muted hover:text-primary ${skipCount === items.length ? "font-medium text-primary" : ""}`}
            >
              全排除
            </button>
            <span className="opacity-35">·</span>
            <button
              type="button"
              onClick={() => setAll("keep_reimburse")}
              className={`rounded-full px-2 py-0.5 transition-colors hover:bg-muted hover:text-primary ${keepCount === items.length ? "font-medium text-primary" : ""}`}
            >
              全保留
            </button>
          </div>
        ) : (
          <Badge variant="warning" label="防重拦截" />
        )}
      </div>

      <div className="divide-y divide-border">
        {items.map((it) => {
          const dec = decisions[it.key] ?? "skip_duplicate";
          const isSkip = dec === "skip_duplicate";
          return (
            <div
              key={it.key}
              className={`px-4 py-3 transition-opacity ${isSkip ? "bg-muted/20" : "bg-card"}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`min-w-0 truncate text-[12.5px] font-medium tabular-nums ${
                    isSkip ? "text-secondary line-through decoration-border" : "text-primary"
                  }`}
                >
                  {isBatch ? it.title : it.candidateLine}
                </span>
                <div className="flex shrink-0 items-center gap-2">
                  {it.inspectIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => inspect(it)}
                      title="查看原件"
                      className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] text-secondary transition-colors hover:bg-muted hover:text-primary"
                    >
                      <Eye className="h-3 w-3" />
                      <span>原件</span>
                    </button>
                  )}
                  {isBatch && (
                    <DecisionPill
                      value={dec}
                      onChange={(next) => setDecisions((p) => ({ ...p, [it.key]: next }))}
                    />
                  )}
                </div>
              </div>

              <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-secondary">
                <Badge variant="warning" label={it.matchedBadge} />
                <span className="tabular-nums text-primary/85">{it.matchedTitle}</span>
                {it.matchedReason && (
                  <span className="text-[11px] text-secondary">· {it.matchedReason}</span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex items-center justify-between gap-3 border-t border-border bg-muted/35 px-4 py-2.5">
        {isBatch ? (
          <>
            <span className="tabular-nums text-[11.5px] text-secondary">
              排除 <strong className="font-semibold text-primary">{skipCount}</strong> 笔 · 保留{" "}
              <strong className="font-semibold text-primary">{keepCount}</strong> 笔
            </span>
            <Button variant="primary" size="sm" label="确认处理" onClick={submitBatch} />
          </>
        ) : (
          <div className="flex w-full items-center justify-end gap-2">
            <Button
              variant="secondary"
              size="sm"
              label="仍需报销"
              onClick={() => submitSingle("keep_reimburse", "已确认为可报销")}
            />
            <Button
              variant="primary"
              size="sm"
              label="排除重复"
              onClick={() => submitSingle("skip_duplicate", "已排除重复票据")}
            />
          </div>
        )}
      </div>
    </div>
  );
}
