import type { ReimbursedRecord } from "../types/agui";
import type { LedgerDateBasis, LedgerPeriod, LedgerStatsPayload } from "../types/ledgerStats";

export async function fetchLedgerStats(params: {
  period: LedgerPeriod;
  dateBasis: LedgerDateBasis;
  month: string | null;
}): Promise<LedgerStatsPayload> {
  const qs = new URLSearchParams();
  qs.set("period", params.period);
  qs.set("dateBasis", params.dateBasis);
  if (params.month) {
    qs.set("month", params.month);
  }
  const res = await fetch(`/api/ledger/stats?${qs.toString()}`);
  if (!res.ok) {
    throw new Error(`加载台账统计失败（${res.status}）`);
  }
  return (await res.json()) as LedgerStatsPayload;
}

export function getRecordEffectiveDate(
  record: ReimbursedRecord,
  dateBasis: LedgerDateBasis,
): string {
  if (dateBasis === "submitted") return record.submittedAt;
  return record.serviceDate ?? record.submittedAt;
}

export function getRecordMonthKey(record: ReimbursedRecord, dateBasis: LedgerDateBasis): string {
  const d = getRecordEffectiveDate(record, dateBasis);
  return d.length >= 7 ? d.slice(0, 7) : "未知月份";
}

export function formatMonthHeading(monthKey: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!m) return monthKey;
  return `${m[1]}年${Number(m[2])}月`;
}

export function matchesLedgerPeriod(
  record: ReimbursedRecord,
  period: LedgerPeriod,
  dateBasis: LedgerDateBasis,
  selectedMonth: string | null,
  now: Date = new Date(),
): boolean {
  const ym = getRecordMonthKey(record, dateBasis);
  if (selectedMonth) {
    return ym === selectedMonth;
  }
  if (period === "all") return true;

  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  const pad = (n: number) => String(n).padStart(2, "0");

  if (period === "this_month") {
    return ym === `${y}-${pad(m)}`;
  }
  if (period === "last_month") {
    const py = m === 1 ? y - 1 : y;
    const pm = m === 1 ? 12 : m - 1;
    return ym === `${py}-${pad(pm)}`;
  }
  if (period === "this_year") {
    return ym.startsWith(`${y}-`);
  }
  if (period === "this_quarter") {
    const qStart = Math.floor((m - 1) / 3) * 3 + 1;
    const months = new Set([qStart, qStart + 1, qStart + 2].map((mm) => `${y}-${pad(mm)}`));
    return months.has(ym);
  }
  return true;
}
