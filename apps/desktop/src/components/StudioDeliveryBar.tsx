import { Check, Loader2, Send, Settings } from "lucide-react";
import { useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useWorkbenchStore } from "../lib/useWorkbenchStore";
import { fmtCents, parseCents } from "./sheets/sheetFormat";

export function StudioDeliveryBar({
  onOpenApprovalPreview,
}: {
  onOpenApprovalPreview: () => void;
}) {
  const { invoices, desktopStatus, updateInvoiceStatus, setActiveNav } = useWorkbenchStore(
    useShallow((s) => ({
      invoices: s.invoices,
      desktopStatus: s.desktopStatus,
      updateInvoiceStatus: s.updateInvoiceStatus,
      setActiveNav: s.setActiveNav,
    })),
  );
  const [marking, setMarking] = useState(false);

  const ready = invoices.filter((i) => i.status === "confirmed");
  const submittedCount = invoices.filter((i) => i.status === "submitted").length;
  const pendingCount = invoices.filter(
    (i) =>
      i.status === "pending" || i.status === "needs_input" || i.status === "duplicate_suspected",
  ).length;

  if (ready.length === 0) {
    if (invoices.length === 0) return null;
    return (
      <div className="no-print flex items-center justify-between border-t border-black/[0.06] bg-[#fbfbfd] px-3.5 py-2.5 text-[11.5px] text-[#6e6e73]">
        <span>
          {pendingCount > 0
            ? `还有 ${pendingCount} 笔待核验，确认可报销后可发起审批`
            : `本批次 ${submittedCount} 笔票据已全部报销`}
        </span>
        <button
          type="button"
          disabled
          className="inline-flex items-center gap-1 rounded-full bg-black/[0.06] px-2.5 py-1 text-[11px] font-medium text-[#86868b]"
        >
          <Send className="h-3 w-3" />
          提交审批
        </button>
      </div>
    );
  }

  const totalCents = ready.reduce((sum, i) => sum + parseCents(i.amountYuan), 0);
  const hasFeishuApproval = Boolean(desktopStatus?.hasFeishuApproval);

  const handleMarkSubmitted = async () => {
    setMarking(true);
    try {
      await updateInvoiceStatus(
        ready.map((i) => i.id),
        "submitted",
      );
    } finally {
      setMarking(false);
    }
  };

  return (
    <div className="no-print border-t border-black/[0.06] bg-white px-3.5 py-2.5">
      <div className="flex items-center justify-between text-[11.5px]">
        <span className="text-[#6e6e73]">本批次待报销 · {ready.length} 笔</span>
        <span className="apple-num font-semibold text-[#1d1d1f]">¥{fmtCents(totalCents)}</span>
      </div>

      <div className="mt-2 flex items-center gap-2">
        {hasFeishuApproval ? (
          <>
            <button
              type="button"
              onClick={onOpenApprovalPreview}
              className="apple-ease inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-[#0071e3] py-1.5 text-[12px] font-medium text-white shadow-[0_1px_2px_rgba(0,113,227,0.28)] hover:bg-[#0077ed] active:scale-[0.98]"
            >
              <Send className="h-3.5 w-3.5" />
              预览并提交飞书审批
            </button>
            <button
              type="button"
              disabled={marking}
              onClick={() => void handleMarkSubmitted()}
              title="若已在外部系统提单，直接标记本批次已报销并写入全局防重台账"
              className="apple-ease inline-flex items-center justify-center gap-1 rounded-full border border-black/[0.09] bg-[#f5f5f7] px-3 py-1.5 text-[11.5px] font-medium text-[#424245] hover:bg-black/[0.07] disabled:opacity-45"
            >
              <Check className="h-3 w-3 text-[#1d7a36]" />
              标记已报
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              disabled={marking}
              onClick={() => void handleMarkSubmitted()}
              className="apple-ease inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-[#1d7a36] py-1.5 text-[12px] font-medium text-white hover:bg-[#196b2f] active:scale-[0.98] disabled:opacity-45"
            >
              {marking ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Check className="h-3.5 w-3.5" />
              )}
              标记本批次已报销
            </button>
            <button
              type="button"
              onClick={() => setActiveNav("settings")}
              className="apple-ease inline-flex items-center justify-center gap-1 rounded-full border border-black/[0.09] bg-white px-3 py-1.5 text-[11.5px] font-medium text-[#0071e3] hover:bg-[#f5f9ff]"
            >
              <Settings className="h-3 w-3" />
              配置飞书审批
            </button>
          </>
        )}
      </div>
    </div>
  );
}
