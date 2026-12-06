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
    <section className="apple-surface shrink-0 overflow-hidden rounded-[18px]">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2.5 text-[12.5px]">
          <Banknote className="h-4 w-4 shrink-0 text-[#1d7a36]" />
          <span className="font-semibold text-[#1d1d1f]">批次到账核销</span>
          {pendingBatches.length > 0 ? (
            <span className="apple-num rounded-full bg-[#ff9500]/12 px-2.5 py-0.5 text-[11px] font-medium text-[#b25000]">
              {pendingBatches.length} 个批次待结清 · ¥{formatMoney(pendingCents)}
            </span>
          ) : (
            <span className="apple-num inline-flex items-center gap-1 rounded-full bg-[#34c759]/12 px-2.5 py-0.5 text-[11px] font-medium text-[#1d7a36]">
              <CheckCircle2 className="h-3 w-3" />
              全部 {relevant.length} 个批次已结清（¥{formatMoney(settledCents)}）
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="apple-ease inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] font-medium text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f]"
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
        <div className="divide-y divide-black/[0.05] border-t border-black/[0.05] bg-white">
          {relevant.map((s) => {
            const isSettled = Boolean(s.settledAt);
            const isBusy = busyId === s.threadId;
            const amountCents = parseCents(s.totalAmountYuan ?? "0");
            return (
              <div
                key={s.threadId}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-[12px] hover:bg-[#f5f5f7]/45"
              >
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => void onOpenBatch(s.threadId)}
                    className="inline-flex min-w-0 items-center gap-1.5 font-medium text-[#1d1d1f] hover:text-[#0071e3]"
                  >
                    <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[#86868b]" />
                    <span className="truncate">{s.title}</span>
                  </button>
                  <span className="apple-num shrink-0 text-[11px] text-[#86868b]">
                    已申报 {s.submittedCount ?? 0} 笔
                  </span>
                </div>

                <div className="flex shrink-0 items-center gap-3">
                  <span className="apple-num text-[13.5px] font-semibold text-[#1d1d1f]">
                    ¥{formatMoney(amountCents)}
                  </span>

                  {isSettled ? (
                    <span className="apple-num inline-flex items-center gap-1 rounded-full bg-[#34c759]/12 px-2.5 py-0.5 text-[11px] font-medium text-[#1d7a36]">
                      <CheckCircle2 className="h-3 w-3" />
                      已结清 · {s.settledAt}
                    </span>
                  ) : (
                    <span className="rounded-full bg-[#ff9500]/12 px-2.5 py-0.5 text-[11px] font-medium text-[#b25000]">
                      待结清
                    </span>
                  )}

                  {isSettled ? (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void toggleSettle(s)}
                      className="apple-ease rounded-full px-2.5 py-1 text-[11px] font-medium text-[#86868b] hover:bg-black/[0.05] hover:text-[#1d1d1f] disabled:opacity-45"
                    >
                      撤销
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void toggleSettle(s)}
                      className="apple-ease rounded-full bg-[#1d1d1f] px-3 py-1 text-[11px] font-medium text-white hover:bg-[#1d7a36] active:scale-[0.97] disabled:opacity-45"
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
