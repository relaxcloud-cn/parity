import { Check, Loader2, RefreshCw, ShieldCheck } from "lucide-react";
import { useMemo, useState } from "react";
import { useWorkbenchStore } from "../../lib/useWorkbenchStore";
import { CardRenderer } from "../CardRenderer";
import { fmtCents, parseCents } from "../sheets/sheetFormat";
import { ApprovalQueueTable } from "./ApprovalQueueTable";
import { ReimbursedLedgerTable } from "./ReimbursedLedgerTable";

export function ApprovalHistoryView() {
  const {
    invoices,
    reimbursedLedger,
    activeSessionTitle,
    desktopStatus,
    timeline,
    running,
    startPrompt,
    handleCardAction,
    selectInvoice,
    updateInvoiceStatus,
    openBatch,
    setActiveNav,
  } = useWorkbenchStore();
  const [subTab, setSubTab] = useState<"queue" | "history">(
    invoices.some((i) => i.status === "confirmed") ? "queue" : "history",
  );
  const [previewRequested, setPreviewRequested] = useState(false);

  const readyToSubmit = invoices.filter((i) => i.status === "confirmed");
  const localSubmittedIds = useMemo(
    () => new Set(invoices.filter((i) => i.status === "submitted").map((i) => i.id)),
    [invoices],
  );

  const stats = useMemo(() => {
    const queueCents = readyToSubmit.reduce((s, i) => s + parseCents(i.amountYuan), 0);
    const approved = reimbursedLedger.filter((r) => r.status !== "PENDING");
    const inFlight = reimbursedLedger.filter((r) => r.status === "PENDING");
    const approvedCents = approved.reduce((s, r) => s + parseCents(r.amountYuan), 0);
    const inFlightCents = inFlight.reduce((s, r) => s + parseCents(r.amountYuan), 0);
    const protectedCount = reimbursedLedger.filter((r) => Boolean(r.invoiceNumber)).length;
    return {
      queueCents,
      approvedCount: approved.length,
      approvedCents,
      inFlightCount: inFlight.length,
      inFlightCents,
      protectedCount,
    };
  }, [readyToSubmit, reimbursedLedger]);

  const approvalCards = timeline.filter(
    (item) => item.kind === "card" && item.card.card_type === "approval_confirm",
  );
  const latestApprovalCard = approvalCards[approvalCards.length - 1];

  const handleGeneratePreview = () => {
    setSubTab("queue");
    setPreviewRequested(true);
    void startPrompt("为当前可报销票据生成审批单预览，供提交前逐笔核对");
  };

  const handleSyncApprovals = () => {
    setActiveNav("workbench");
    void startPrompt("同步飞书企业历史报销审批记录到本地防重台账");
  };

  return (
    <div className="apple-enter flex h-full flex-col gap-3.5 overflow-hidden">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="apple-surface rounded-[18px] px-4 py-3.5">
          <div className="text-[11px] font-medium text-[#86868b]">本批次待提交</div>
          <div className="apple-num mt-1 text-[20px] font-semibold tracking-[-0.02em] text-[#1d1d1f]">
            ¥{fmtCents(stats.queueCents)}
          </div>
          <div className="mt-0.5 text-[11px] text-[#6e6e73]">
            {readyToSubmit.length} 份 · {activeSessionTitle}
          </div>
        </div>

        <div className="apple-surface rounded-[18px] px-4 py-3.5">
          <div className="text-[11px] font-medium text-[#86868b]">累计已报销（共享台账）</div>
          <div className="apple-num mt-1 text-[20px] font-semibold tracking-[-0.02em] text-[#1d7a36]">
            ¥{fmtCents(stats.approvedCents)}
          </div>
          <div className="mt-0.5 text-[11px] text-[#6e6e73]">共 {stats.approvedCount} 笔已入账</div>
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
          <div className="mt-0.5 text-[11px] text-[#6e6e73]">
            含 {stats.protectedCount} 个发票号精确指纹
          </div>
        </div>
      </div>

      <div className="apple-surface flex flex-wrap items-center justify-between gap-2.5 rounded-[20px] px-4 py-3">
        <div className="flex rounded-[12px] bg-black/[0.05] p-0.5">
          <button
            type="button"
            onClick={() => setSubTab("queue")}
            className={`apple-ease rounded-[10px] px-3.5 py-1.5 text-[12px] font-medium ${
              subTab === "queue"
                ? "bg-white text-[#1d1d1f] shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
                : "text-[#6e6e73] hover:text-[#1d1d1f]"
            }`}
          >
            本批次待提交（{readyToSubmit.length}）
          </button>
          <button
            type="button"
            onClick={() => setSubTab("history")}
            className={`apple-ease rounded-[10px] px-3.5 py-1.5 text-[12px] font-medium ${
              subTab === "history"
                ? "bg-white text-[#1d1d1f] shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
                : "text-[#6e6e73] hover:text-[#1d1d1f]"
            }`}
          >
            历史已报销台账（{reimbursedLedger.length}）
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[12px]">
          {desktopStatus?.hasFeishuApproval && (
            <button
              type="button"
              disabled={running}
              onClick={handleSyncApprovals}
              className="apple-ease inline-flex items-center gap-1.5 rounded-full border border-black/[0.08] bg-white px-3.5 py-1.5 text-[12px] font-medium text-[#1d1d1f] hover:bg-[#f5f5f7] disabled:opacity-45"
            >
              <RefreshCw className="h-3.5 w-3.5 text-[#6e6e73]" />
              同步企业审批
            </button>
          )}
          {subTab === "queue" && readyToSubmit.length > 0 && (
            <button
              type="button"
              onClick={() =>
                void updateInvoiceStatus(
                  readyToSubmit.map((r) => r.id),
                  "submitted",
                )
              }
              className="apple-ease inline-flex items-center gap-1.5 rounded-full border border-[#34c759]/35 bg-[#34c759]/10 px-3.5 py-1.5 text-[12px] font-medium text-[#1d7a36] hover:bg-[#34c759]/18 active:scale-[0.98]"
            >
              <Check className="h-3.5 w-3.5" />
              全部标记已报销
            </button>
          )}
          <button
            type="button"
            disabled={running || readyToSubmit.length === 0}
            onClick={handleGeneratePreview}
            className="apple-ease inline-flex items-center gap-1.5 rounded-full bg-[#0071e3] px-4 py-1.5 text-[12px] font-medium text-white hover:bg-[#0077ed] active:scale-[0.98] disabled:opacity-45"
          >
            {running && previewRequested && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            生成审批单预览
          </button>
        </div>
      </div>

      <div className="apple-surface flex-1 space-y-4 overflow-y-auto rounded-[20px] p-5">
        {subTab === "queue" ? (
          <>
            {running && previewRequested && (
              <div className="flex items-center gap-2 rounded-2xl border border-[#0071e3]/20 bg-[#f5f9ff] px-4 py-3 text-[12px] text-[#0071e3]">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>正在核验重复报销记录并生成审批单预览…</span>
              </div>
            )}

            {latestApprovalCard && latestApprovalCard.kind === "card" && (
              <CardRenderer
                card={latestApprovalCard.card}
                state={latestApprovalCard.state}
                resolutionLabel={latestApprovalCard.resolutionLabel}
                onAction={(action, label) => void handleCardAction(action, label)}
                onInspectInvoice={selectInvoice}
              />
            )}

            <ApprovalQueueTable
              activeSessionTitle={activeSessionTitle}
              rows={readyToSubmit}
              onMarkSubmitted={(ids) => updateInvoiceStatus(ids, "submitted")}
            />
          </>
        ) : (
          <ReimbursedLedgerTable
            records={reimbursedLedger}
            localSubmittedIds={localSubmittedIds}
            onRevertToConfirmed={(id) => updateInvoiceStatus([id], "confirmed")}
            onOpenBatch={openBatch}
          />
        )}
      </div>
    </div>
  );
}
