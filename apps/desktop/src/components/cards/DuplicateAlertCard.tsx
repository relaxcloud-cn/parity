import { AlertTriangle, Eye } from "lucide-react";
import type { AgUiCard, CardAction } from "../../types/agui";

interface Props {
  card: AgUiCard;
  onAction: (action: CardAction, label: string) => void;
  onInspectInvoice: (id: string) => void;
}

export function DuplicateAlertCard({ card, onAction, onInspectInvoice }: Props) {
  const invoiceId = String(card.payload.invoiceId ?? "");
  const candidateDate = String(card.payload.candidateDate ?? "");
  const candidateSummary = String(card.payload.candidateSummary ?? "");
  const matchedApprovalId = String(card.payload.matchedApprovalId ?? "");
  const matchedTitle = String(card.payload.matchedTitle ?? "");
  const matchedReason = String(card.payload.matchedReason ?? "");

  return (
    <div className="rounded-[16px] border border-[#ff9500]/25 bg-[#fffaf2] p-4 shadow-[0_1px_3px_rgba(0,0,0,0.03)]">
      <div className="flex items-center gap-2 text-[13px] font-semibold text-[#1d1d1f]">
        <AlertTriangle className="h-4 w-4 text-[#ff9500]" />
        <span>{card.title}</span>
      </div>

      <div className="mt-3 space-y-1.5 rounded-xl border border-black/[0.05] bg-white p-3 text-[12px] text-[#424245]">
        <div>
          <span className="text-[#86868b]">待核验票据：</span>
          <span className="apple-num">
            {candidateDate} · {candidateSummary}
          </span>
        </div>
        <div>
          <span className="text-[#86868b]">匹配历史台账：</span>
          <span className="apple-num font-medium text-[#b25000]">{matchedApprovalId}</span>
          <span className="ml-1.5">{matchedTitle}</span>
        </div>
        <div className="text-[11.5px] text-[#b25000]">{matchedReason}</div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() =>
            onAction(
              { card_id: card.card_id, action: "skip_duplicate", payload: { invoiceId } },
              "已排除重复票据",
            )
          }
          className="apple-ease rounded-full bg-[#1d1d1f] px-3.5 py-1.5 text-[12px] font-medium text-white hover:bg-[#3a3a3c] active:scale-[0.98]"
        >
          排除（已报销）
        </button>
        <button
          type="button"
          onClick={() =>
            onAction(
              { card_id: card.card_id, action: "keep_reimburse", payload: { invoiceId } },
              "已确认为可报销",
            )
          }
          className="apple-ease rounded-full border border-black/[0.1] bg-white px-3.5 py-1.5 text-[12px] font-medium text-[#1d1d1f] hover:bg-[#f5f5f7] active:scale-[0.98]"
        >
          仍需报销
        </button>
        {invoiceId && (
          <button
            type="button"
            onClick={() => onInspectInvoice(invoiceId)}
            className="apple-ease ml-auto inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[12px] font-medium text-[#6e6e73] hover:bg-black/[0.04] hover:text-[#1d1d1f]"
          >
            <Eye className="h-3.5 w-3.5" />
            查验明细
          </button>
        )}
      </div>
    </div>
  );
}
