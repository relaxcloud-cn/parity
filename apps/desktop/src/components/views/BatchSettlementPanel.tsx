import { Banknote, CheckCircle2, ChevronDown, ChevronUp, FolderOpen } from "lucide-react";
import { useState } from "react";
import type { SessionSummary } from "../../types/agui";
import { parseCents } from "../sheets/sheetFormat";

interface Props {
  sessions: SessionSummary[];
  onSettle: (threadId: string, settled: boolean) => Promise<boolean>;
  onOpenBatch: (threadId: string) => Promise<void>;
}

function formatMoney(cents: number): string {
  return (cents / 100).toLocaleString("zh-CN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function BatchSettlementPanel({ sessions, onSettle, onOpenBatch }: Props) {
  const relevant = sessions
    .filter((s) => (s.submittedCount ?? 0) > 0 || Boolean(s.settledAt))
    .sort((a, b) => Number(Boolean(a.settledAt)) - Number(Boolean(b.settledAt)));

  const pendingBatches = relevant.filter((s) => !s.settledAt);
  const [expanded, setExpanded] = useState(() => pendingBatches.length > 0);
  const [busyId, setBusyId] = useState<string | null>(null);

  if (relevant.length === 0) return null;

  const settledCents = relevant
    .filter((s) => Boolean(s.settledAt))
    .reduce((sum, s) => sum + parseCents(s.totalAmountYuan ?? "0"), 0);
  const pendingCents = pendingBatches.reduce(
    (sum, s) => sum + parseCents(s.totalAmountYuan ?? "0"),
    0,
  );

  const toggleSettle = async (s: SessionSummary) => {
    setBusyId(s.threadId);
    try {
      await onSettle(s.threadId, !s.settledAt);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="border border-border bg-card shadow-xs shrink-0 overflow-hidden rounded-[18px]">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2.5 text-[12.5px]">
          <Banknote className="h-4 w-4 shrink-0 text-success" />
          <span className="font-semibold text-primary">批次到账核销</span>
          {pendingBatches.length > 0 ? (
            <span className="tabular-nums rounded-full bg-warning-muted px-2.5 py-0.5 text-[11px] font-medium text-warning">
              {pendingBatches.length} 个批次待结清 · ¥{formatMoney(pendingCents)}
            </span>
          ) : (
            <span className="tabular-nums inline-flex items-center gap-1 rounded-full bg-success-muted px-2.5 py-0.5 text-[11px] font-medium text-success">
              <CheckCircle2 className="h-3 w-3" />
              全部 {relevant.length} 个批次已结清（¥{formatMoney(settledCents)}）
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="transition-colors inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] font-medium text-secondary hover:bg-muted hover:text-primary"
        >
          {expanded ? "收起" : `管理 ${relevant.length} 个批次`}
          {expanded ? (
            <ChevronUp className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          )}
        </button>
      </div>

      {expanded && (
        <div className="divide-y divide-border border-t border-border bg-card">
          {relevant.map((s) => {
            const isSettled = Boolean(s.settledAt);
            const isBusy = busyId === s.threadId;
            const amountCents = parseCents(s.totalAmountYuan ?? "0");
            return (
              <div
                key={s.threadId}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-[12px] hover:bg-muted/45"
              >
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => void onOpenBatch(s.threadId)}
                    className="inline-flex min-w-0 items-center gap-1.5 font-medium text-primary hover:text-accent"
                  >
                    <FolderOpen className="h-3.5 w-3.5 shrink-0 text-secondary" />
                    <span className="truncate">{s.title}</span>
                  </button>
                  <span className="tabular-nums shrink-0 text-[11px] text-secondary">
                    已申报 {s.submittedCount ?? 0} 笔
                  </span>
                </div>

                <div className="flex shrink-0 items-center gap-3">
                  <span className="tabular-nums text-[13.5px] font-semibold text-primary">
                    ¥{formatMoney(amountCents)}
                  </span>

                  {isSettled ? (
                    <span className="tabular-nums inline-flex items-center gap-1 rounded-full bg-success-muted px-2.5 py-0.5 text-[11px] font-medium text-success">
                      <CheckCircle2 className="h-3 w-3" />
                      已结清 · {s.settledAt}
                    </span>
                  ) : (
                    <span className="rounded-full bg-warning-muted px-2.5 py-0.5 text-[11px] font-medium text-warning">
                      待结清
                    </span>
                  )}

                  {isSettled ? (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void toggleSettle(s)}
                      className="transition-colors rounded-full px-2.5 py-1 text-[11px] font-medium text-secondary hover:bg-muted hover:text-primary disabled:opacity-45"
                    >
                      撤销
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void toggleSettle(s)}
                      className="transition-opacity rounded-full bg-accent-bg px-3 py-1 text-[11px] font-medium text-on-accent hover:opacity-90 active:scale-[0.97] disabled:opacity-45"
                    >
                      确认到账
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
