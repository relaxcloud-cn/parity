import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { ArrowRightLeft, Check, X } from "lucide-react";
import { useMemo, useState } from "react";
import {
  extractSubstituteCandidates,
  formatCentsYuan,
  parseCentsField,
} from "../../lib/cardParsers";
import type { AgUiCard, CardAction, SubstituteAmountMode } from "../../types/agui";

const str = (p: Record<string, unknown>, k: string, fb = "") =>
  typeof p[k] === "string" ? (p[k] as string) : fb;

export function SubstituteMatchCard({
  card,
  onAction,
}: {
  card: AgUiCard;
  onAction: (action: CardAction, label: string) => void;
}) {
  const p = card.payload;
  const expenseId = str(p, "expenseId");
  const originalPurpose = str(p, "originalPurpose", "无票支出");
  const originalDate = str(p, "originalDate", "-");
  const actualPaidCents = parseCentsField(p.actualPaidCents, str(p, "actualPaidYuan", "0.00"));
  const candidates = useMemo(() => extractSubstituteCandidates(p.candidates), [p.candidates]);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(
    () => new Set(candidates.map((c) => c.id)),
  );
  const [amountMode, setAmountMode] = useState<SubstituteAmountMode>("actual_paid");
  const [purpose, setPurpose] = useState(originalPurpose);

  const chosen = candidates.filter((c) => selectedIds.has(c.id));
  const totalFaceCents = chosen.reduce((s, c) => s + c.faceCents, 0);
  const finalCents =
    amountMode === "ticket_face" ? totalFaceCents : Math.min(actualPaidCents, totalFaceCents);
  const diffCents = totalFaceCents - actualPaidCents;

  const toggle = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleConfirm = () => {
    if (chosen.length === 0) return;
    const modeText = amountMode === "actual_paid" ? "按实付" : "按票面";
    onAction(
      {
        card_id: card.card_id,
        action: "confirm_substitute_pair",
        payload: {
          expenseId,
          substituteIds: chosen.map((c) => c.id),
          amountMode,
          reimburseDescription: purpose.trim() || originalPurpose,
        },
      },
      `已确认替票冲抵（${modeText} ¥${formatCentsYuan(finalCents)} · ${chosen.length} 张替票）`,
    );
  };

  return (
    <Card
      padding={4}
      variant="default"
      elevation="low"
      style={{ borderLeft: "3px solid var(--color-accent)" }}
    >
      <VStack gap={3}>
        <HStack justify="between" align="center" gap={2}>
          <HStack align="center" gap={1.5}>
            <ArrowRightLeft className="h-4 w-4 text-accent" />
            <Text size="sm" weight="semibold">
              {card.title}
            </Text>
          </HStack>
          <Badge variant="info" label="仅限替票池" />
        </HStack>

        <Card padding={3} variant="muted">
          <VStack gap={1.5}>
            <HStack justify="between" align="center">
              <Text size="xsm" color="secondary">
                原无票支出 · {originalDate}
              </Text>
              <Text size="sm" weight="semibold" hasTabularNumbers>
                实付 ¥{formatCentsYuan(actualPaidCents)}
              </Text>
            </HStack>
            <TextInput
              label="原消费事由"
              isLabelHidden
              size="sm"
              value={purpose}
              onChange={setPurpose}
              placeholder="填写写入贴票单的原消费事由"
            />
          </VStack>
        </Card>

        <VStack gap={1.5}>
          {candidates.map((c) => {
            const checked = selectedIds.has(c.id);
            return (
              <Card key={c.id} padding={2} variant={checked ? "default" : "muted"}>
                <div className="flex items-center justify-between gap-2 text-xs">
                  <HStack align="center" gap={2} className="min-w-0">
                    <CheckboxInput
                      label={`选择 ${c.vendor}`}
                      isLabelHidden
                      size="sm"
                      value={checked}
                      onChange={() => toggle(c.id)}
                    />
                    <VStack gap={0} className="min-w-0">
                      <Text size="xsm" weight="medium">
                        {c.vendor}
                      </Text>
                      <Text size="xsm" color="secondary">
                        {c.date}
                        {c.invoiceNumber ? ` · 票号 ${c.invoiceNumber.slice(-8)}` : ""}
                      </Text>
                    </VStack>
                  </HStack>
                  <Text size="xsm" weight="semibold" hasTabularNumbers>
                    票面 ¥{formatCentsYuan(c.faceCents)}
                  </Text>
                </div>
              </Card>
            );
          })}
        </VStack>

        <Card padding={2} variant="muted">
          <HStack justify="between" align="center" gap={2} wrap="wrap">
            <Text size="xsm" color="secondary" hasTabularNumbers>
              票面 ¥{formatCentsYuan(totalFaceCents)}
              {diffCents > 0
                ? `（超出 ¥${formatCentsYuan(diffCents)}）`
                : diffCents < 0
                  ? `（尚差 ¥${formatCentsYuan(-diffCents)}）`
                  : "（一致）"}
            </Text>
            <SegmentedControl
              label="冲抵金额口径"
              value={amountMode}
              onChange={(v) => setAmountMode(v as SubstituteAmountMode)}
              size="sm"
            >
              <SegmentedControlItem
                value="actual_paid"
                label={`按实付 ¥${formatCentsYuan(Math.min(actualPaidCents, totalFaceCents))}`}
              />
              <SegmentedControlItem
                value="ticket_face"
                label={`按票面 ¥${formatCentsYuan(totalFaceCents)}`}
              />
            </SegmentedControl>
          </HStack>
        </Card>

        <HStack justify="end" gap={2}>
          <Button
            variant="ghost"
            size="sm"
            label="暂不配对"
            icon={<X className="h-3.5 w-3.5" />}
            onClick={() =>
              onAction(
                { card_id: card.card_id, action: "cancel_substitute_pair", payload: { expenseId } },
                "暂不配对替票",
              )
            }
          />
          <Button
            variant="primary"
            size="sm"
            isDisabled={chosen.length === 0}
            label={`确认冲抵（报销 ¥${formatCentsYuan(finalCents)}）`}
            icon={<Check className="h-3.5 w-3.5" />}
            onClick={handleConfirm}
          />
        </HStack>
      </VStack>
    </Card>
  );
}
