import { ArrowUpRight, FolderOpen, Loader2, RefreshCw, ShieldCheck, Wallet } from "lucide-react";
import type { DesktopStatus } from "../../types/agui";
import type {
  AdvanceExposureDto,
  LedgerStatsPayload,
  PeriodSummaryDto,
} from "../../types/ledgerStats";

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
    <div className="apple-surface flex flex-col justify-between rounded-[18px] px-4 py-3.5">
      <div>
        <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-[#86868b]">
          <span>{periodLabel}</span>
          {summary?.momDeltaPctLabel && (
            <span
              className={`apple-num inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                summary.momPositive
                  ? "bg-[#34c759]/12 text-[#1d7a36]"
                  : "bg-[#ff3b30]/10 text-[#d70015]"
              }`}
              title={`较上期变动 ¥${summary.momDeltaYuan ?? "0.00"}`}
            >
              环比 {summary.momDeltaPctLabel}
            </span>
          )}
        </div>
        <div className="apple-num mt-1 text-[22px] font-semibold tracking-[-0.02em] text-[#1d7a36]">
          ¥{summary?.approvedYuan ?? "0.00"}
        </div>
      </div>
      <div className="apple-num mt-1.5 flex flex-wrap items-center justify-between gap-1 border-t border-black/[0.05] pt-2 text-[11px] text-[#6e6e73]">
        <span>
          {count} 笔 · {summary?.batchCount ?? 0} 批次
        </span>
        {count > 0 && (
          <span className="text-[#86868b]">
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
    <div className="apple-surface flex flex-col justify-between rounded-[18px] px-4 py-3.5">
      <div>
        <div className="flex items-center justify-between text-[11px] font-medium text-[#86868b]">
          <span className="inline-flex items-center gap-1">
            <Wallet className="h-3 w-3 text-[#0071e3]" />
            未报销垫付（全局实时）
          </span>
          {totalCount > 0 && (
            <span className="apple-num rounded-full bg-[#0071e3]/10 px-2 py-0.5 text-[10px] font-medium text-[#0071e3]">
              {totalCount} 笔未提
            </span>
          )}
        </div>
        <div className="apple-num mt-1 text-[22px] font-semibold tracking-[-0.02em] text-[#0071e3]">
          ¥{advance?.totalYuan ?? "0.00"}
        </div>
      </div>
      <div className="mt-1.5 border-t border-black/[0.05] pt-2 text-[11px] text-[#6e6e73]">
        <div className="apple-num flex items-center justify-between gap-2">
          <span>可提交 ¥{advance?.confirmedYuan ?? "0.00"}</span>
          <span className="text-[#86868b]">待核验 ¥{advance?.pendingYuan ?? "0.00"}</span>
        </div>
        {advance && advance.batches.length > 0 && (
          <div className="mt-1.5 flex flex-wrap gap-1">
            {advance.batches.slice(0, 2).map((b) => (
              <button
                key={b.batchId}
                type="button"
                onClick={() => onOpenBatch(b.batchId)}
                className="apple-ease inline-flex max-w-full items-center gap-1 rounded-full bg-[#0071e3]/[0.08] px-2 py-0.5 text-[10px] font-medium text-[#0071e3] hover:bg-[#0071e3]/15"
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
    <div className="apple-surface flex flex-col justify-between rounded-[18px] px-4 py-3.5">
      <div>
        <div className="flex items-center justify-between text-[11px] font-medium text-[#86868b]">
          <span>重复报销防重保护</span>
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
              hasFeishu ? "bg-[#34c759]/12 text-[#1d7a36]" : "bg-black/[0.05] text-[#6e6e73]"
            }`}
          >
            <ShieldCheck className="h-3 w-3" />
            {hasFeishu ? "审批已连接" : "本地模式"}
          </span>
        </div>
        <div className="apple-num mt-1 text-[22px] font-semibold tracking-[-0.02em] text-[#1d1d1f]">
          {totalCount} 条记录
        </div>
      </div>
      <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-black/[0.05] pt-2 text-[11px] text-[#6e6e73]">
        <span>已归档 {protectedCount} 份发票号校验记录</span>
        {hasFeishu && (
          <button
            type="button"
            disabled={syncing}
            onClick={onSyncApprovals}
            className="inline-flex items-center gap-1 font-medium text-[#0071e3] hover:underline disabled:opacity-50"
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

      <div className="apple-surface flex flex-col justify-between rounded-[18px] px-4 py-3.5">
        <div>
          <div className="flex items-center justify-between text-[11px] font-medium text-[#86868b]">
            <span>审批中 / 在途</span>
            <span className="rounded-full bg-[#ff9500]/12 px-2 py-0.5 text-[10px] font-medium text-[#b25000]">
              待回款
            </span>
          </div>
          <div className="apple-num mt-1 text-[22px] font-semibold tracking-[-0.02em] text-[#b25000]">
            ¥{summary?.inFlightYuan ?? "0.00"}
          </div>
        </div>
        <div className="apple-num mt-1.5 border-t border-black/[0.05] pt-2 text-[11px] text-[#6e6e73]">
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
