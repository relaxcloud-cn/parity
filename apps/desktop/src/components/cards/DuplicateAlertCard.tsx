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
    <div className="rounded-xl border border-amber-300 bg-amber-50/70 p-3.5 shadow-xs">
      <div className="flex items-center gap-2 text-sm font-semibold text-amber-900">
        <AlertTriangle className="h-4 w-4 text-amber-600" />
        <span>{card.title}</span>
      </div>

      <div className="mt-2.5 grid gap-2 rounded-lg bg-white/90 p-2.5 text-xs text-slate-700 border border-amber-200/70">
        <div>
          <span className="font-medium text-slate-500">当前新票：</span>
          <span>
            {candidateDate} · {candidateSummary}
          </span>
        </div>
        <div>
          <span className="font-medium text-slate-500">命中历史：</span>
          <span className="font-mono text-amber-800">{matchedApprovalId}</span>
          <span className="ml-1.5">{matchedTitle}</span>
        </div>
        <div className="text-amber-700">{matchedReason}</div>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() =>
            onAction(
              { card_id: card.card_id, action: "skip_duplicate", payload: { invoiceId } },
              "已跳过重复票",
            )
          }
          className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-700"
        >
          跳过（已报销）
        </button>
        <button
          type="button"
          onClick={() =>
            onAction(
              { card_id: card.card_id, action: "keep_reimburse", payload: { invoiceId } },
              "已确认仍需报销",
            )
          }
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          仍需报销
        </button>
        {invoiceId && (
          <button
            type="button"
            onClick={() => onInspectInvoice(invoiceId)}
            className="ml-auto inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs text-slate-600 hover:bg-amber-100"
          >
            <Eye className="h-3.5 w-3.5" />
            看原票
          </button>
        )}
      </div>
    </div>
  );
}
