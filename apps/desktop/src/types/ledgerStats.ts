export type LedgerPeriod = "all" | "this_year" | "this_quarter" | "this_month" | "last_month";
export type LedgerDateBasis = "service" | "submitted";

export interface PeriodSummaryDto {
  approvedCents: number;
  approvedYuan: string;
  approvedCount: number;
  inFlightCents: number;
  inFlightYuan: string;
  inFlightCount: number;
  batchCount: number;
  totalLedgerCount: number;
  totalProtectedCount: number;
  avgAmountYuan: string;
  maxAmountYuan: string;
  momDeltaYuan: string | null;
  momDeltaPctLabel: string | null;
  momPositive: boolean | null;
}

export interface AdvanceBatchDto {
  batchId: string;
  batchTitle: string;
  count: number;
  amountCents: number;
  amountYuan: string;
}

export interface AdvanceExposureDto {
  totalCents: number;
  totalYuan: string;
  totalCount: number;
  confirmedCents: number;
  confirmedYuan: string;
  confirmedCount: number;
  pendingCents: number;
  pendingYuan: string;
  pendingCount: number;
  batchCount: number;
  batches: AdvanceBatchDto[];
}

export interface MonthlyTrendPointDto {
  month: string;
  label: string;
  approvedCents: number;
  approvedYuan: string;
  approvedCount: number;
  inFlightCents: number;
  inFlightYuan: string;
  inFlightCount: number;
  totalCents: number;
  totalYuan: string;
  dailyCents: number;
  travelCents: number;
  entertainmentCents: number;
  otherCents: number;
}

export interface CategoryBreakdownDto {
  key: string;
  label: string;
  amountCents: number;
  amountYuan: string;
  count: number;
  sharePct: string;
  shareRatio: number;
}

export interface RankItemDto {
  name: string;
  amountCents: number;
  amountYuan: string;
  count: number;
  sharePct: string;
  shareRatio: number;
}

export interface LedgerStatsPayload {
  periodLabel: string;
  dateBasis: LedgerDateBasis;
  selectedMonth: string | null;
  summary: PeriodSummaryDto;
  advance: AdvanceExposureDto;
  monthlyTrend: MonthlyTrendPointDto[];
  categoryBreakdown: CategoryBreakdownDto[];
  topProjects: RankItemDto[];
  topVendors: RankItemDto[];
}
