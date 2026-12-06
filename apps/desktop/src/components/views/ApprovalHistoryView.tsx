import { Check, CheckCircle2, Clock, Loader2, RotateCcw, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { useWorkbenchStore } from "../../lib/useWorkbenchStore";
import { CardRenderer } from "../CardRenderer";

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
  } = useWorkbenchStore();
  const [subTab, setSubTab] = useState<"queue" | "history">("queue");
  const [previewRequested, setPreviewRequested] = useState(false);

  const readyToSubmit = invoices.filter((i) => i.status === "confirmed");
  const localSubmittedIds = new Set(
    invoices.filter((i) => i.status === "submitted").map((i) => i.id),
  );

  const approvalCards = timeline.filter(
    (item) => item.kind === "card" && item.card.card_type === "approval_confirm",
  );
  const latestApprovalCard = approvalCards[approvalCards.length - 1];

  const handleGeneratePreview = () => {
    setSubTab("queue");
    setPreviewRequested(true);
    void startPrompt("为当前可报销票据生成审批单预览，供提交前逐笔核对");
  };

  return (
    <div className="apple-enter flex h-full flex-col gap-3.5 overflow-hidden">
      <div className="apple-surface flex items-center justify-between rounded-[20px] px-4 py-3">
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
            历史已报销台账 · 共享（{reimbursedLedger.length}）
          </button>
        </div>

        <div className="flex items-center gap-2.5 text-[12px]">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-medium ${
              desktopStatus?.hasFeishuApproval
                ? "bg-[#34c759]/12 text-[#1d7a36]"
                : "bg-black/[0.05] text-[#6e6e73]"
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            {desktopStatus?.hasFeishuApproval ? "审批服务已连接" : "审批服务待配置"}
          </span>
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

            {readyToSubmit.length === 0 ? (
              <div className="mx-auto mt-12 max-w-md rounded-2xl border border-dashed border-black/[0.08] bg-[#f5f5f7]/60 p-8 text-center text-[12.5px] text-[#6e6e73]">
                <Clock className="mx-auto h-6 w-6 text-[#aeaeb2]" />
                <p className="mt-2.5 font-semibold text-[#1d1d1f]">
                  「{activeSessionTitle}」暂无待提交的可报销单据
                </p>
                <p className="mt-1 text-[12px] text-[#86868b]">
                  在当前批次的工作台完成合规核验与归类后，可报销票据将汇总至此队列。
                </p>
              </div>
            ) : (
              <div className="divide-y divide-black/[0.05] rounded-2xl border border-black/[0.06] bg-white">
                {readyToSubmit.map((row) => (
                  <div
                    key={row.id}
                    className="flex items-center justify-between gap-4 px-4 py-3.5 text-[12.5px]"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-[#1d1d1f]">{row.vendor}</div>
                      <div className="mt-0.5 truncate text-[11.5px] text-[#86868b]">
                        {row.serviceDate} · {row.description}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <span className="apple-num text-[14px] font-semibold text-[#1d1d1f]">
                        ¥{row.amountYuan}
                      </span>
                      <button
                        type="button"
                        onClick={() => void updateInvoiceStatus([row.id], "submitted")}
                        className="apple-ease inline-flex items-center gap-1 rounded-full border border-[#34c759]/35 bg-[#34c759]/10 px-3 py-1 text-[11.5px] font-medium text-[#1d7a36] hover:bg-[#34c759]/20 active:scale-[0.98]"
                      >
                        <Check className="h-3 w-3" />
                        标记已报销
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        ) : reimbursedLedger.length === 0 ? (
          <div className="mx-auto mt-12 max-w-md rounded-2xl border border-dashed border-black/[0.08] bg-[#f5f5f7]/60 p-8 text-center text-[12.5px] text-[#6e6e73]">
            <CheckCircle2 className="mx-auto h-6 w-6 text-[#aeaeb2]" />
            <p className="mt-2.5 font-semibold text-[#1d1d1f]">历史已报销台账（跨批次共享）</p>
            <p className="mt-1 text-[12px] leading-relaxed text-[#86868b]">
              仅汇总所有批次已提交审批、手动标记已报销或从企业审批同步的历史记录，用于跨批次与跨期补开发票的防重核验；未报销票据仅在各自批次内可见。
            </p>
          </div>
        ) : (
          <div className="divide-y divide-black/[0.05] rounded-2xl border border-black/[0.06] bg-white">
            {reimbursedLedger.map((row) => (
              <div
                key={row.id}
                className="flex items-center justify-between gap-4 px-4 py-3.5 text-[12.5px]"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-[#1d1d1f]">{row.title}</span>
                    <span className="rounded-full bg-[#34c759]/12 px-2 py-0.5 text-[10.5px] font-medium text-[#1d7a36]">
                      {row.status === "PENDING" ? "审批中" : "已报销"}
                    </span>
                    <span className="rounded-full bg-black/[0.05] px-2 py-0.5 text-[10.5px] text-[#6e6e73]">
                      {row.source === "feishu" ? "企业审批" : "已入台账"}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate text-[11.5px] text-[#86868b]">
                    {row.submittedAt} · {row.summary}
                    {row.invoiceNumber ? ` · 票号 ${row.invoiceNumber}` : ""}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <span className="apple-num text-[14px] font-semibold text-[#6e6e73]">
                    ¥{row.amountYuan}
                  </span>
                  {localSubmittedIds.has(row.id) && (
                    <button
                      type="button"
                      onClick={() => void updateInvoiceStatus([row.id], "confirmed")}
                      className="apple-ease inline-flex items-center gap-1 rounded-full border border-black/[0.09] bg-[#f5f5f7] px-3 py-1 text-[11.5px] font-medium text-[#6e6e73] hover:bg-black/[0.07] hover:text-[#1d1d1f] active:scale-[0.98]"
                    >
                      <RotateCcw className="h-3 w-3" />
                      移回待提交
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
