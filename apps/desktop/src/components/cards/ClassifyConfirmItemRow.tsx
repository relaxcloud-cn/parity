import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Eye, MessageSquarePlus } from "lucide-react";
import type { ClassifyCardItem } from "../../lib/cardParsers";
import type { InvoiceCategory } from "../../types/agui";

export type ClassifyChoice = InvoiceCategory | "exclude";

const CHOICES: { value: ClassifyChoice; label: string }[] = [
  { value: "daily", label: "日常" },
  { value: "travel", label: "差旅" },
  { value: "entertainment", label: "招待" },
  { value: "exclude", label: "不报销" },
];

interface Props {
  item: ClassifyCardItem;
  choice: ClassifyChoice;
  project: string;
  adjustedAmount: string;
  note: string;
  showExplain: boolean;
  showSingleEntFields: boolean;
  ent: { location: string; purpose: string };
  onChoiceChange: (choice: ClassifyChoice) => void;
  onProjectChange: (val: string) => void;
  onAdjustedAmountChange: (val: string) => void;
  onNoteChange: (val: string) => void;
  onToggleExplain: () => void;
  onEntChange: (next: { location: string; purpose: string }) => void;
  onInspect: (id: string) => void;
  onSelectInvoice?: ((id: string) => void) | undefined;
}

function ExplainFields(p: {
  isExcluded: boolean;
  originalAmount: string;
  adjustedAmount: string;
  note: string;
  onAdjustedAmountChange: (v: string) => void;
  onNoteChange: (v: string) => void;
}) {
  return (
    <div className="grid grid-cols-1 gap-2 rounded-xl border border-border/70 bg-card/80 p-2.5 sm:grid-cols-[140px_1fr]">
      {!p.isExcluded && (
        <TextInput
          label="实报金额（元）"
          size="sm"
          value={p.adjustedAmount}
          onChange={p.onAdjustedAmountChange}
          placeholder={`原价 ${p.originalAmount}`}
        />
      )}
      <div className={p.isExcluded ? "sm:col-span-2" : undefined}>
        <TextInput
          label="补充说明 / 解释"
          size="sm"
          value={p.note}
          onChange={p.onNoteChange}
          placeholder={
            p.isExcluded
              ? "说明不报销原因（如：私人行程、已重开发票）"
              : "解释行程或核减口径（如：已扣减私人行程，仅报加班部分）"
          }
        />
      </div>
    </div>
  );
}

export function ClassifyConfirmItemRow(p: Props) {
  const { item, choice } = p;
  const isExcluded = choice === "exclude";
  const hasCustom = Boolean(
    p.note.trim() || (p.adjustedAmount.trim() && p.adjustedAmount !== item.amountYuan),
  );
  const displayAmount =
    p.adjustedAmount.trim() && !isExcluded ? p.adjustedAmount.trim() : item.amountYuan;

  return (
    <div className={isExcluded ? "opacity-65 transition-opacity" : "transition-opacity"}>
      <Card padding={3} variant="muted">
        <VStack gap={2}>
          <HStack justify="between" align="center" gap={2} wrap="wrap">
            <HStack align="center" gap={1.5} className="min-w-0">
              <button
                type="button"
                onClick={() => item.invoiceId && p.onSelectInvoice?.(item.invoiceId)}
                className="truncate text-left hover:text-accent"
              >
                <Text size="xsm" weight="semibold">
                  {item.vendor}
                </Text>
              </button>
              <span className={isExcluded ? "line-through text-secondary" : undefined}>
                <Text size="xsm" weight="semibold" hasTabularNumbers>
                  ¥{displayAmount}
                </Text>
              </span>
              {item.invoiceId && (
                <Button
                  variant="ghost"
                  size="sm"
                  label="原件"
                  icon={<Eye className="h-3 w-3" />}
                  onClick={() => p.onInspect(item.invoiceId)}
                />
              )}
              <Button
                variant={p.showExplain || hasCustom ? "secondary" : "ghost"}
                size="sm"
                label={hasCustom ? "已填说明" : "核减 / 说明"}
                icon={<MessageSquarePlus className="h-3 w-3" />}
                onClick={p.onToggleExplain}
              />
            </HStack>

            <SegmentedControl
              label={`${item.vendor}处理方式`}
              value={choice}
              onChange={(v) => p.onChoiceChange(v as ClassifyChoice)}
              size="sm"
            >
              {CHOICES.map((c) => (
                <SegmentedControlItem key={c.value} value={c.value} label={c.label} />
              ))}
            </SegmentedControl>
          </HStack>

          <Text size="xsm" color="secondary" hasTabularNumbers>
            {item.date}
            {item.description ? ` · ${item.description}` : ""}
          </Text>

          {!isExcluded && choice === "travel" && (
            <TextInput
              label="归属项目"
              isLabelHidden
              size="sm"
              value={p.project}
              onChange={p.onProjectChange}
              placeholder="归属项目（差旅必填，如：XX项目）"
            />
          )}

          {p.showSingleEntFields && !isExcluded && choice === "entertainment" && (
            <div className="grid grid-cols-2 gap-2">
              <TextInput
                label="招待地点"
                isLabelHidden
                size="sm"
                value={p.ent.location}
                onChange={(v) => p.onEntChange({ ...p.ent, location: v })}
                placeholder="招待地点"
              />
              <TextInput
                label="招待事由"
                isLabelHidden
                size="sm"
                value={p.ent.purpose}
                onChange={(v) => p.onEntChange({ ...p.ent, purpose: v })}
                placeholder="招待事由"
              />
            </div>
          )}

          {p.showExplain && (
            <ExplainFields
              isExcluded={isExcluded}
              originalAmount={item.amountYuan}
              adjustedAmount={p.adjustedAmount}
              note={p.note}
              onAdjustedAmountChange={p.onAdjustedAmountChange}
              onNoteChange={p.onNoteChange}
            />
          )}
        </VStack>
      </Card>
    </div>
  );
}
