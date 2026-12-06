import { RefreshCw, ShieldCheck } from "lucide-react";
import { useMemo } from "react";
import { useWorkbenchStore } from "../../lib/useWorkbenchStore";
import { fmtCents, parseCents } from "../sheets/sheetFormat";
import { ReimbursedLedgerTable } from "./ReimbursedLedgerTable";

export function ApprovalHistoryView() {
  const {
    reimbursedLedger,
    desktopStatus,
    startPrompt,
    updateInvoiceStatus,
    openBatch,
    setActiveNav,
  } = useWorkbenchStore();

  const localSubmittedIds = useMemo(
    () => new Set(reimbursedLedger.filter((r) => Boolean(r.batchId)).map((r) => r.id)),
    [reimbursedLedger],
  );

  const stats = useMemo(() => {
    const approved = reimbursedLedger.filter((r) => r.status !== "PENDING");
    const inFlight = reimbursedLedger.filter((r) => r.status === "PENDING");
    const approvedCents = approved.reduce((s, r) => s + parseCents(r.amountYuan), 0);
    const inFlightCents = inFlight.reduce((s, r) => s + parseCents(r.amountYuan), 0);
    const dailyCents = approved
      .filter((r) => r.category === "daily")
      .reduce((s, r) => s + parseCents(r.amountYuan), 0);
    const travelCents = approved
      .filter((r) => r.category === "travel")
      .reduce((s, r) => s + parseCents(r.amountYuan), 0);
    const entertainmentCents = approved
      .filter((r) => r.category === "entertainment")
      .reduce((s, r) => s + parseCents(r.amountYuan), 0);
    const batchCount = new Set(reimbursedLedger.map((r) => r.batchId).filter(Boolean)).size;
    const protectedCount = reimbursedLedger.filter((r) => Boolean(r.invoiceNumber)).length;
    return {
      approvedCount: approved.length,
      approvedCents,
      inFlightCount: inFlight.length,
      inFlightCents,
      dailyCents,
      travelCents,
      entertainmentCents,
      batchCount,
      protectedCount,
    };
  }, [reimbursedLedger]);

  const handleSyncApprovals = () => {
    setActiveNav("workbench");
    void startPrompt("同步飞书企业历史报销审批记录到本地防重台账");
  };

  return (
    <div className="apple-enter flex h-full flex-col gap-3.5 overflow-hidden">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="apple-surface rounded-[18px] px-4 py-3.5">
          <div className="text-[11px] font-medium text-[#86868b]">累计已报销（全局共享）</div>
          <div className="apple-num mt-1 text-[20px] font-semibold tracking-[-0.02em] text-[#1d7a36]">
            ¥{fmtCents(stats.approvedCents)}
          </div>
          <div className="mt-0.5 text-[11px] text-[#6e6e73]">
            共 {stats.approvedCount} 笔 · 覆盖 {stats.batchCount} 个批次
          </div>
        </div>

        <div className="apple-surface rounded-[18px] px-4 py-3.5">
          <div className="text-[11px] font-medium text-[#86868b]">按费用类型汇总</div>
          <div className="apple-num mt-1.5 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[12px]">
            <span className="text-[#1d1d1f]">
              日常 <strong className="font-semibold">¥{fmtCents(stats.dailyCents)}</strong>
            </span>
            <span className="text-[#1d1d1f]">
              差旅 <strong className="font-semibold">¥{fmtCents(stats.travelCents)}</strong>
            </span>
            {stats.entertainmentCents > 0 && (
              <span className="text-[#1d1d1f]">
                招待{" "}
                <strong className="font-semibold">¥{fmtCents(stats.entertainmentCents)}</strong>
              </span>
            )}
          </div>
          <div className="mt-1 text-[11px] text-[#6e6e73]">仅统计已报销入账记录</div>
        </div>

        <div className="apple-surface rounded-[18px] px-4 py-3.5">
          <div className="text-[11px] font-medium text-[#86868b]">审批中 / 在途</div>
          <div className="apple-num mt-1 text-[20px] font-semibold tracking-[-0.02em] text-[#b25000]">
            ¥{fmtCents(stats.inFlightCents)}
          </div>
          <div className="mt-0.5 text-[11px] text-[#6e6e73]">{stats.inFlightCount} 笔待办审批</div>
        </div>

        <div className="apple-surface rounded-[18px] px-4 py-3.5">
          <div className="flex items-center justify-between text-[11px] font-medium text-[#86868b]">
            <span>防重底库保护</span>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                desktopStatus?.hasFeishuApproval
                  ? "bg-[#34c759]/12 text-[#1d7a36]"
                  : "bg-black/[0.05] text-[#6e6e73]"
              }`}
            >
              <ShieldCheck className="h-3 w-3" />
              {desktopStatus?.hasFeishuApproval ? "审批已连接" : "本地模式"}
            </span>
          </div>
          <div className="apple-num mt-1 text-[20px] font-semibold tracking-[-0.02em] text-[#1d1d1f]">
            {reimbursedLedger.length} 条记录
          </div>
          <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-[#6e6e73]">
            <span>含 {stats.protectedCount} 个发票号精确指纹</span>
            {desktopStatus?.hasFeishuApproval && (
              <button
                type="button"
                onClick={handleSyncApprovals}
                className="inline-flex items-center gap-1 font-medium text-[#0071e3] hover:underline"
              >
                <RefreshCw className="h-3 w-3" />
                同步
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="apple-surface flex-1 overflow-y-auto rounded-[20px] p-5">
        <ReimbursedLedgerTable
          records={reimbursedLedger}
          localSubmittedIds={localSubmittedIds}
          onRevertToConfirmed={(id) => updateInvoiceStatus([id], "confirmed")}
          onOpenBatch={openBatch}
        />
      </div>
    </div>
  );
}
