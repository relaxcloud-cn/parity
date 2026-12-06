import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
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
    <Card padding={0} variant="muted">
      <button
        type="button"
        disabled={!expandable}
        onClick={() => expandable && setExpanded((v) => !v)}
        className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left ${
          expandable ? "cursor-pointer hover:bg-surface/60" : "cursor-default"
        }`}
      >
        <HStack align="center" gap={2}>
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-success" />
          <Text size="xsm" weight="medium">
            {card.title}
          </Text>
        </HStack>
        <HStack align="center" gap={1.5}>
          <Badge variant="success" label={resolutionLabel ?? "已确认处理"} />
          {expandable &&
            (expanded ? (
              <ChevronDown className="h-3.5 w-3.5 text-secondary" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 text-secondary" />
            ))}
        </HStack>
      </button>

      {expandable && expanded && (
        <div className="border-t border-border px-3 py-2.5">
          <VStack gap={1.5}>
            {dupItems.map((it) => (
              <Card key={it.key} padding={2} variant="default">
                <VStack gap={1}>
                  <HStack justify="between" align="start" gap={2}>
                    <Text size="xsm" weight="medium">
                      {it.title}
                    </Text>
                    {it.inspectIds[0] && (
                      <Button
                        variant="ghost"
                        size="sm"
                        label="查看"
                        icon={<Eye className="h-3 w-3" />}
                        onClick={() => onInspectInvoice(it.inspectIds[0] ?? "")}
                      />
                    )}
                  </HStack>
                  <Text size="xsm" color="secondary">
                    {it.candidateLine}
                  </Text>
                  <HStack wrap="wrap" align="center" gap={1.5}>
                    <Badge variant="neutral" label={it.matchedBadge} />
                    <Text size="xsm" color="secondary">
                      {it.matchedTitle}
                      {it.matchedReason ? ` · ${it.matchedReason}` : ""}
                    </Text>
                  </HStack>
                </VStack>
              </Card>
            ))}
          </VStack>
        </div>
      )}
    </Card>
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
