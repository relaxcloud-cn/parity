import { CheckCircle2, ChevronDown, ChevronRight, Eye } from "lucide-react";
import { useState } from "react";
import { extractDuplicateItems } from "../lib/cardParsers";
import type { AgUiCard, CardAction, CardState } from "../types/agui";
import { ApprovalConfirmCard } from "./cards/ApprovalConfirmCard";
import { BatchKickoffCard } from "./cards/BatchKickoffCard";
import { ClassifyConfirmCard } from "./cards/ClassifyConfirmCard";
import { DuplicateAlertCard } from "./cards/DuplicateAlertCard";
import { FeishuAuthCard } from "./cards/FeishuAuthCard";
import { FxConfirmCard } from "./cards/FxConfirmCard";
import { PrintPacketCard } from "./cards/PrintPacketCard";
import { ProfileSetupCard } from "./cards/ProfileSetupCard";
import { SubstituteMatchCard } from "./cards/SubstituteMatchCard";

interface Props {
  card: AgUiCard;
  state: CardState;
  resolutionLabel?: string | undefined;
  onAction: (action: CardAction, label: string) => void;
  onInspectInvoice: (id: string) => void;
}

function ResolvedCardBar({
  card,
  resolutionLabel,
  onInspectInvoice,
}: {
  card: AgUiCard;
  resolutionLabel?: string | undefined;
  onInspectInvoice: (id: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const dupItems = card.card_type === "duplicate_alert" ? extractDuplicateItems(card) : [];
  const expandable = dupItems.length > 0;

  return (
    <div className="rounded-[14px] border border-black/[0.06] bg-[#f5f5f7]/80 text-[12px] text-[#6e6e73]">
      <button
        type="button"
        disabled={!expandable}
        onClick={() => expandable && setExpanded((v) => !v)}
        className={`flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left ${
          expandable ? "cursor-pointer hover:bg-black/[0.02]" : "cursor-default"
        }`}
      >
        <span className="inline-flex items-center gap-2">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#34c759]" />
          <span className="font-medium text-[#1d1d1f]">{card.title}</span>
        </span>
        <span className="inline-flex items-center gap-1.5 font-medium text-[#1d7a36]">
          <span>{resolutionLabel ?? "已确认处理"}</span>
          {expandable &&
            (expanded ? (
              <ChevronDown className="h-3.5 w-3.5 text-[#86868b]" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 text-[#86868b]" />
            ))}
        </span>
      </button>

      {expandable && expanded && (
        <div className="space-y-1.5 border-t border-black/[0.05] px-3.5 py-2.5">
          {dupItems.map((it) => (
            <div
              key={it.key}
              className="rounded-xl border border-black/[0.05] bg-white px-3 py-2 text-[11.5px]"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="font-medium text-[#1d1d1f]">{it.title}</span>
                {it.inspectIds[0] && (
                  <button
                    type="button"
                    onClick={() => onInspectInvoice(it.inspectIds[0] ?? "")}
                    className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-[#0071e3] hover:underline"
                  >
                    <Eye className="h-3 w-3" />
                    查看
                  </button>
                )}
              </div>
              <div className="mt-0.5 text-[#424245]">{it.candidateLine}</div>
              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-[#86868b]">
                <span className="rounded bg-black/[0.05] px-1.5 py-0.5 text-[10px] text-[#6e6e73]">
                  {it.matchedBadge}
                </span>
                <span>{it.matchedTitle}</span>
                {it.matchedReason && <span>· {it.matchedReason}</span>}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function CardRenderer({ card, state, resolutionLabel, onAction, onInspectInvoice }: Props) {
  if (state === "resolved" || state === "dismissed") {
    return (
      <ResolvedCardBar
        card={card}
        resolutionLabel={resolutionLabel}
        onInspectInvoice={onInspectInvoice}
      />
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
      return (
        <ClassifyConfirmCard card={card} onAction={onAction} onInspectInvoice={onInspectInvoice} />
      );
    case "print_packet":
      return <PrintPacketCard card={card} onAction={onAction} />;
    case "approval_confirm":
      return <ApprovalConfirmCard card={card} onAction={onAction} />;
    case "substitute_match":
      return <SubstituteMatchCard card={card} onAction={onAction} />;
    case "habit_change_proposal":
      return null;
  }
}
