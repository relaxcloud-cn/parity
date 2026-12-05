import { CheckCircle2 } from "lucide-react";
import type { AgUiCard, CardAction, CardState } from "../types/agui";
import { ApprovalConfirmCard } from "./cards/ApprovalConfirmCard";
import { ClassifyConfirmCard } from "./cards/ClassifyConfirmCard";
import { DuplicateAlertCard } from "./cards/DuplicateAlertCard";
import { PrintPacketCard } from "./cards/PrintPacketCard";

interface Props {
  card: AgUiCard;
  state: CardState;
  resolutionLabel?: string | undefined;
  onAction: (action: CardAction, label: string) => void;
  onInspectInvoice: (id: string) => void;
}

export function CardRenderer({ card, state, resolutionLabel, onAction, onInspectInvoice }: Props) {
  if (state === "resolved" || state === "dismissed") {
    return (
      <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
        <span className="inline-flex items-center gap-1.5">
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
          <span className="font-medium text-slate-700">{card.title}</span>
        </span>
        <span className="text-emerald-700">{resolutionLabel ?? "已完成"}</span>
      </div>
    );
  }

  switch (card.card_type) {
    case "duplicate_alert":
      return (
        <DuplicateAlertCard card={card} onAction={onAction} onInspectInvoice={onInspectInvoice} />
      );
    case "classify_confirm":
      return <ClassifyConfirmCard card={card} onAction={onAction} />;
    case "print_packet":
      return <PrintPacketCard card={card} onAction={onAction} />;
    case "approval_confirm":
      return <ApprovalConfirmCard card={card} onAction={onAction} />;
  }
}
