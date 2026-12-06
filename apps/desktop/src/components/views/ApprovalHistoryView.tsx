import { CalendarRange, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { syncFeishuApprovalsNow } from "../../lib/approvalApi";
import {
  fetchLedgerStats,
  formatMonthHeading,
  matchesLedgerPeriod,
} from "../../lib/ledgerStatsApi";
import { useWorkbenchStore } from "../../lib/useWorkbenchStore";
import type { LedgerDateBasis, LedgerPeriod, LedgerStatsPayload } from "../../types/ledgerStats";
import { BatchSettlementPanel } from "./BatchSettlementPanel";
import { LedgerAnalyticsPanel } from "./LedgerAnalyticsPanel";
import { LedgerSummaryCards } from "./LedgerSummaryCards";
import { ReimbursedLedgerTable } from "./ReimbursedLedgerTable";

const PERIOD_OPTIONS: { key: LedgerPeriod; label: string }[] = [
  { key: "all", label: "全部" },
  { key: "this_year", label: "本年" },
  { key: "this_quarter", label: "本季" },
  { key: "this_month", label: "本月" },
  { key: "last_month", label: "上月" },
];

export function ApprovalHistoryView() {
  const {
    reimbursedLedger,
    invoices,
    sessions,
    desktopStatus,
    hydrateFromBackend,
    updateInvoiceStatus,
    settleSession,
    openBatch,
  } = useWorkbenchStore();
  const [syncing, setSyncing] = useState(false);
  const [period, setPeriod] = useState<LedgerPeriod>("all");
  const [dateBasis, setDateBasis] = useState<LedgerDateBasis>("service");
  const [selectedMonth, setSelectedMonth] = useState<string | null>(null);
  const [stats, setStats] = useState<LedgerStatsPayload | null>(null);

  const dataVersion = `${reimbursedLedger.length}:${invoices.length}`;
  const loadStats = useCallback(async () => {
    try {
      const payload = await fetchLedgerStats({ period, dateBasis, month: selectedMonth });
      setStats(payload);
    } catch {
      // Offline / demo fallback handled gracefully
    }
  }, [period, dateBasis, selectedMonth]);

  useEffect(() => {
    if (dataVersion) {
      void loadStats();
    }
  }, [loadStats, dataVersion]);

  const localSubmittedIds = useMemo(
    () => new Set(reimbursedLedger.filter((r) => Boolean(r.batchId)).map((r) => r.id)),
    [reimbursedLedger],
  );

  const settledBatchMap = useMemo(
    () =>
      Object.fromEntries(
        sessions.filter((s) => Boolean(s.settledAt)).map((s) => [s.threadId, s.settledAt ?? ""]),
      ),
    [sessions],
  );

  const periodRecords = useMemo(
    () => reimbursedLedger.filter((r) => matchesLedgerPeriod(r, period, dateBasis, selectedMonth)),
    [reimbursedLedger, period, dateBasis, selectedMonth],
  );

  const handleSelectPeriod = (next: LedgerPeriod) => {
    setPeriod(next);
    setSelectedMonth(null);
  };

  const handleSyncApprovals = async () => {
    setSyncing(true);
    try {
      await syncFeishuApprovalsNow();
      await hydrateFromBackend();
      await loadStats();
    } finally {
      setSyncing(false);
    }
  };

  const handleRevertToConfirmed = async (id: string) => {
    await updateInvoiceStatus([id], "confirmed");
    await loadStats();
  };

  return (
    <div className="apple-enter h-full space-y-3.5 overflow-y-auto pr-0.5 pb-4">
      <div className="apple-surface flex flex-wrap items-center justify-between gap-2.5 rounded-[18px] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#1d1d1f]">
            <CalendarRange className="h-3.5 w-3.5 text-[#0071e3]" />
            账期视图
          </span>
          <div className="flex rounded-full bg-black/[0.05] p-0.5 text-[11px]">
            {PERIOD_OPTIONS.map((opt) => {
              const active = !selectedMonth && period === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => handleSelectPeriod(opt.key)}
                  className={`apple-ease rounded-full px-2.5 py-1 font-medium ${
                    active
                      ? "bg-white text-[#1d1d1f] shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
                      : "text-[#6e6e73] hover:text-[#1d1d1f]"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {selectedMonth && (
            <button
              type="button"
              onClick={() => setSelectedMonth(null)}
              className="apple-ease inline-flex items-center gap-1 rounded-full bg-[#0071e3]/12 px-2.5 py-1 text-[11px] font-medium text-[#0071e3] hover:bg-[#0071e3]/18"
            >
              单月下钻：{formatMonthHeading(selectedMonth)}
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 text-[11px] text-[#6e6e73]">
          <span>归属口径</span>
          <div className="flex rounded-full bg-black/[0.05] p-0.5">
            {(
              [
                { key: "service", label: "业务发生月" },
                { key: "submitted", label: "提交报销月" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setDateBasis(opt.key)}
                className={`apple-ease rounded-full px-2.5 py-1 font-medium ${
                  dateBasis === opt.key
                    ? "bg-white text-[#1d1d1f] shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
                    : "text-[#6e6e73] hover:text-[#1d1d1f]"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <LedgerSummaryCards
        stats={stats}
        fallbackRecordCount={reimbursedLedger.length}
        desktopStatus={desktopStatus}
        syncing={syncing}
        onSyncApprovals={() => void handleSyncApprovals()}
        onOpenBatch={(bid) => void openBatch(bid)}
      />

      {stats && (
        <LedgerAnalyticsPanel
          stats={stats}
          selectedMonth={selectedMonth}
          onSelectMonth={setSelectedMonth}
        />
      )}

      <BatchSettlementPanel sessions={sessions} onSettle={settleSession} onOpenBatch={openBatch} />

      <div className="apple-surface rounded-[20px] p-5">
        <ReimbursedLedgerTable
          records={periodRecords}
          dateBasis={dateBasis}
          periodLabel={stats?.periodLabel}
          localSubmittedIds={localSubmittedIds}
          settledBatchMap={settledBatchMap}
          onRevertToConfirmed={handleRevertToConfirmed}
          onOpenBatch={openBatch}
        />
      </div>
    </div>
  );
}
