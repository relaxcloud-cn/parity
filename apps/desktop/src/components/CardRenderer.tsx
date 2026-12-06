import { CheckCircle2 } from "lucide-react";
import type { AgUiCard, CardAction, CardState } from "../types/agui";
import { ApprovalConfirmCard } from "./cards/ApprovalConfirmCard";
import { BatchKickoffCard } from "./cards/BatchKickoffCard";
import { ClassifyConfirmCard } from "./cards/ClassifyConfirmCard";
import { DuplicateAlertCard } from "./cards/DuplicateAlertCard";
import { FeishuAuthCard } from "./cards/FeishuAuthCard";
import { FxConfirmCard } from "./cards/FxConfirmCard";
import { PrintPacketCard } from "./cards/PrintPacketCard";
import { ProfileSetupCard } from "./cards/ProfileSetupCard";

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
      <div className="flex items-center justify-between rounded-[14px] border border-black/[0.06] bg-[#f5f5f7]/80 px-3.5 py-2.5 text-[12px] text-[#6e6e73]">
        <span className="inline-flex items-center gap-2">
          <CheckCircle2 className="h-3.5 w-3.5 text-[#34c759]" />
          <span className="font-medium text-[#1d1d1f]">{card.title}</span>
        </span>
        <span className="font-medium text-[#1d7a36]">{resolutionLabel ?? "已确认处理"}</span>
      </div>
    );
  }

  switch (card.card_type) {
    case "profile_setup":
      return <ProfileSetupCard card={card} onAction={onAction} />;
    case "batch_kickoff":
      return <BatchKickoffCard card={card} onAction={onAction} />;
    case "feishu_auth":
      return <FeishuAuthCard card={card} onAction={onAction} />;
    case "fx_confirm":
      return <FxConfirmCard card={card} onAction={onAction} />;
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
    case "habit_change_proposal":
      return null;
  }
}
