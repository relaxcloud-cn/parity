import { CheckCircle2, Clock, Loader2, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { useWorkbenchStore } from "../../lib/useWorkbenchStore";
import { CardRenderer } from "../CardRenderer";

export function ApprovalHistoryView() {
  const {
    invoices,
    desktopStatus,
    timeline,
    running,
    startPrompt,
    handleCardAction,
    selectInvoice,
  } = useWorkbenchStore();
  const [subTab, setSubTab] = useState<"queue" | "history">("queue");
  const [previewRequested, setPreviewRequested] = useState(false);

  const readyToSubmit = invoices.filter((i) => i.status === "confirmed");
  const submitted = invoices.filter((i) => i.status === "submitted");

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
            待提交报销单（{readyToSubmit.length}）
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
            历史已报销台账（{submitted.length}）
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
                <p className="mt-2.5 font-semibold text-[#1d1d1f]">暂无待提交的可报销单据</p>
                <p className="mt-1 text-[12px] text-[#86868b]">
                  在「报销工作台」完成合规核验与归类后，票据将自动汇总至此队列。
                </p>
              </div>
            ) : (
              <div className="divide-y divide-black/[0.05] rounded-2xl border border-black/[0.06] bg-white">
                {readyToSubmit.map((row) => (
                  <div
                    key={row.id}
                    className="flex items-center justify-between px-4 py-3.5 text-[12.5px]"
                  >
                    <div>
                      <div className="font-medium text-[#1d1d1f]">{row.vendor}</div>
                      <div className="mt-0.5 text-[11.5px] text-[#86868b]">
                        {row.serviceDate} · {row.description}
                      </div>
                    </div>
                    <span className="apple-num text-[14px] font-semibold text-[#1d1d1f]">
                      ¥{row.amountYuan}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </>
        ) : (
          <div className="mx-auto mt-12 max-w-md rounded-2xl border border-dashed border-black/[0.08] bg-[#f5f5f7]/60 p-8 text-center text-[12.5px] text-[#6e6e73]">
            <CheckCircle2 className="mx-auto h-6 w-6 text-[#aeaeb2]" />
            <p className="mt-2.5 font-semibold text-[#1d1d1f]">历史已报销台账</p>
            <p className="mt-1 text-[12px] leading-relaxed text-[#86868b]">
              集中展示审批中与已通过的历史报销记录及对应单号，用于跨期补开发票的重复报销溯源核对。
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
