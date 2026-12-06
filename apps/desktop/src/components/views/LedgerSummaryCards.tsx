import { ArrowUpRight, FolderOpen, Loader2, RefreshCw, ShieldCheck, Wallet } from "lucide-react";
import type { DesktopStatus } from "../../types/agui";
import type {
  AdvanceExposureDto,
  LedgerStatsPayload,
  PeriodSummaryDto,
} from "../../types/ledgerStats";
import { CountUp } from "../ui/CountUp";

interface Props {
  stats: LedgerStatsPayload | null;
  fallbackRecordCount: number;
  desktopStatus: DesktopStatus | null;
  syncing: boolean;
  onSyncApprovals: () => void;
  onOpenBatch: (batchId: string) => void;
}

function ApprovedSummaryCard({
  periodLabel,
  summary,
}: {
  periodLabel: string;
  summary: PeriodSummaryDto | undefined;
}) {
  const count = summary?.approvedCount ?? 0;
  return (
    <div className="border border-border bg-card shadow-xs flex flex-col justify-between rounded-[18px] px-4 py-3.5">
      <div>
        <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-secondary">
          <span>{periodLabel}</span>
          {summary?.momDeltaPctLabel && (
            <span
              className={`tabular-nums inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                summary.momPositive ? "bg-success-muted text-success" : "bg-error-muted text-error"
              }`}
              title={`较上期变动 ¥${summary.momDeltaYuan ?? "0.00"}`}
            >
              环比 {summary.momDeltaPctLabel}
            </span>
          )}
        </div>
        <div className="tabular-nums mt-1 text-[22px] font-semibold tracking-[-0.02em] text-primary">
          <CountUp value={summary?.approvedYuan ?? "0.00"} decimals={2} prefix="¥" />
        </div>
      </div>
      <div className="tabular-nums mt-1.5 flex flex-wrap items-center justify-between gap-1 border-t border-border pt-2 text-[11px] text-secondary">
        <span>
          {count} 笔 · {summary?.batchCount ?? 0} 批次
        </span>
        {count > 0 && (
          <span className="text-secondary">
            均 ¥{summary?.avgAmountYuan} · 最高 ¥{summary?.maxAmountYuan}
          </span>
        )}
      </div>
    </div>
  );
}

function AdvanceExposureCard({
  advance,
  onOpenBatch,
}: {
  advance: AdvanceExposureDto | undefined;
  onOpenBatch: (batchId: string) => void;
}) {
  const totalCount = advance?.totalCount ?? 0;
  return (
    <div className="border border-border bg-card shadow-xs flex flex-col justify-between rounded-[18px] px-4 py-3.5">
      <div>
        <div className="flex items-center justify-between text-[11px] font-medium text-secondary">
          <span className="inline-flex items-center gap-1">
            <Wallet className="h-3 w-3 text-accent" />
            未报销垫付（全局实时）
          </span>
          {totalCount > 0 && (
            <span className="tabular-nums rounded-full bg-accent-muted px-2 py-0.5 text-[10px] font-medium text-accent">
              {totalCount} 笔未提
            </span>
          )}
        </div>
        <div
          className={`tabular-nums mt-1 text-[22px] font-semibold tracking-[-0.02em] ${
            totalCount > 0 ? "text-primary" : "text-secondary"
          }`}
        >
          <CountUp value={advance?.totalYuan ?? "0.00"} decimals={2} prefix="¥" />
        </div>
      </div>
      <div className="mt-1.5 border-t border-border pt-2 text-[11px] text-secondary">
        <div className="tabular-nums flex items-center justify-between gap-2">
          <span>可提交 ¥{advance?.confirmedYuan ?? "0.00"}</span>
          <span className="text-secondary">待核验 ¥{advance?.pendingYuan ?? "0.00"}</span>
        </div>
        {advance && advance.batches.length > 0 && (
          <div className="mt-1.5 flex flex-wrap gap-1">
            {advance.batches.slice(0, 2).map((b) => (
              <button
                key={b.batchId}
                type="button"
                onClick={() => onOpenBatch(b.batchId)}
                className="transition-colors inline-flex max-w-full items-center gap-1 rounded-full bg-accent-muted px-2 py-0.5 text-[10px] font-medium text-accent hover:bg-accent-muted"
                title={`打开批次「${b.batchTitle}」（${b.count} 笔 · ¥${b.amountYuan}）`}
              >
                <FolderOpen className="h-2.5 w-2.5 shrink-0" />
                <span className="truncate">{b.batchTitle}</span>
                <ArrowUpRight className="h-2.5 w-2.5 shrink-0" />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function ProtectionSummaryCard({
  totalCount,
  protectedCount,
  hasFeishu,
  syncing,
  onSyncApprovals,
}: {
  totalCount: number;
  protectedCount: number;
  hasFeishu: boolean;
  syncing: boolean;
  onSyncApprovals: () => void;
}) {
  return (
    <div className="border border-border bg-card shadow-xs flex flex-col justify-between rounded-[18px] px-4 py-3.5">
      <div>
        <div className="flex items-center justify-between text-[11px] font-medium text-secondary">
          <span>重复报销防重保护</span>
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
              hasFeishu ? "bg-success-muted text-success" : "bg-muted text-secondary"
            }`}
          >
            <ShieldCheck className="h-3 w-3" />
            {hasFeishu ? "审批已连接" : "本地模式"}
          </span>
        </div>
        <div className="tabular-nums mt-1 text-[22px] font-semibold tracking-[-0.02em] text-primary">
          <CountUp value={totalCount} suffix=" 条记录" />
        </div>
      </div>
      <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-border pt-2 text-[11px] text-secondary">
        <span>已归档 {protectedCount} 份发票号校验记录</span>
        {hasFeishu && (
          <button
            type="button"
            disabled={syncing}
            onClick={onSyncApprovals}
            className="inline-flex items-center gap-1 font-medium text-accent hover:underline disabled:opacity-50"
          >
            {syncing ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <RefreshCw className="h-3 w-3" />
            )}
            {syncing ? "同步中…" : "同步飞书"}
          </button>
        )}
      </div>
    </div>
  );
}

export function LedgerSummaryCards({
  stats,
  fallbackRecordCount,
  desktopStatus,
  syncing,
  onSyncApprovals,
  onOpenBatch,
}: Props) {
  const summary = stats?.summary;
  const periodLabel = stats ? `${stats.periodLabel} · 已报销` : "已报销总额";

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <ApprovedSummaryCard periodLabel={periodLabel} summary={summary} />

      <div className="border border-border bg-card shadow-xs flex flex-col justify-between rounded-[18px] px-4 py-3.5">
        <div>
          <div className="flex items-center justify-between text-[11px] font-medium text-secondary">
            <span>审批中 / 在途</span>
            <span className="rounded-full bg-warning-muted px-2 py-0.5 text-[10px] font-medium text-warning">
              待回款
            </span>
          </div>
          <div
            className={`tabular-nums mt-1 text-[22px] font-semibold tracking-[-0.02em] ${
              (summary?.inFlightCount ?? 0) > 0 ? "text-warning" : "text-secondary"
            }`}
          >
            <CountUp value={summary?.inFlightYuan ?? "0.00"} decimals={2} prefix="¥" />
          </div>
        </div>
        <div className="tabular-nums mt-1.5 border-t border-border pt-2 text-[11px] text-secondary">
          {summary?.inFlightCount ?? 0} 笔审批处理中 · 归入当前账期
        </div>
      </div>

      <AdvanceExposureCard advance={stats?.advance} onOpenBatch={onOpenBatch} />

      <ProtectionSummaryCard
        totalCount={summary?.totalLedgerCount ?? fallbackRecordCount}
        protectedCount={summary?.totalProtectedCount ?? 0}
        hasFeishu={Boolean(desktopStatus?.hasFeishuApproval)}
        syncing={syncing}
        onSyncApprovals={onSyncApprovals}
      />
    </div>
  );
}
