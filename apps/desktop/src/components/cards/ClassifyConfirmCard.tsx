import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Tag } from "lucide-react";
import { useState } from "react";
import { extractClassifyItems } from "../../lib/cardParsers";
import { useWorkbenchStore } from "../../lib/useWorkbenchStore";
import type { AgUiCard, CardAction } from "../../types/agui";
import { type ClassifyChoice, ClassifyConfirmItemRow } from "./ClassifyConfirmItemRow";

interface Props {
  card: AgUiCard;
  onAction: (action: CardAction, label: string) => void;
  onInspectInvoice?: (id: string) => void;
}

const CHOICE_LABELS: Record<ClassifyChoice, string> = {
  daily: "日常费用",
  travel: "差旅费用",
  entertainment: "业务招待费",
  needs_review: "待核验",
  exclude: "不报销",
};

function buildSubmitLabel(isBatch: boolean, keepCount: number, excludeCount: number): string {
  if (!isBatch) return excludeCount > 0 ? "确认不报销" : "确认归类并入账";
  if (excludeCount === 0) return `确认归类并入账（${keepCount} 笔）`;
  if (keepCount === 0) return `确认全部不报销（${excludeCount} 笔）`;
  return `确认处理（${keepCount} 笔入账 · ${excludeCount} 笔不报销）`;
}

export function ClassifyConfirmCard({ card, onAction, onInspectInvoice }: Props) {
  const invoices = useWorkbenchStore((s) => s.invoices);
  const openOriginalPreview = useWorkbenchStore((s) => s.openOriginalPreview);
  const items = extractClassifyItems(card, invoices);
  const isBatch = items.length > 1;
  const [selected, setSelected] = useState<Record<string, ClassifyChoice>>(() =>
    Object.fromEntries(items.map((it) => [it.key, it.suggested])),
  );
  const [projects, setProjects] = useState<Record<string, string>>(() =>
    Object.fromEntries(items.map((it) => [it.key, it.projectName])),
  );
  const [adjustedAmounts, setAdjustedAmounts] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [ent, setEnt] = useState({ location: "", purpose: "" });

  const inspect = (id: string) => {
    if (!id) return;
    onInspectInvoice?.(id);
    openOriginalPreview([id]);
  };

  const keepCount = items.filter((it) => (selected[it.key] ?? "daily") !== "exclude").length;
  const excludeCount = items.length - keepCount;

  const buildItemPayload = (it: (typeof items)[number]) => {
    const choice = selected[it.key] ?? "daily";
    const exclude = choice === "exclude";
    const proj = (projects[it.key] ?? "").trim();
    const adj = (adjustedAmounts[it.key] ?? "").trim();
    const note = (notes[it.key] ?? "").trim();
    return {
      invoiceId: it.invoiceId,
      category: choice,
      ...(exclude ? { exclude: true } : {}),
      ...(!exclude && proj ? { projectName: proj } : {}),
      ...(!exclude && adj && adj !== it.amountYuan ? { adjustedAmountYuan: adj } : {}),
      ...(note ? { note } : {}),
    };
  };

  const handleSubmit = () => {
    const single = items[0];
    if (!isBatch && single) {
      const choice = selected[single.key] ?? "daily";
      onAction(
        {
          card_id: card.card_id,
          action: "confirm_classify",
          payload: { ...buildItemPayload(single), ...ent },
        },
        choice === "exclude" ? "已标记不报销" : `已归入${CHOICE_LABELS[choice]}`,
      );
      return;
    }
    const resolved = items.map(buildItemPayload);
    const summary =
      excludeCount > 0
        ? `已入账 ${keepCount} 笔、不报销 ${excludeCount} 笔`
        : `已批量归类 ${keepCount} 笔票据`;
    onAction(
      { card_id: card.card_id, action: "confirm_classify_batch", payload: { items: resolved } },
      summary,
    );
  };

  const single = items[0];

  return (
    <Card padding={4} elevation="low">
      <VStack gap={3}>
        <HStack justify="between" align="center" gap={2}>
          <HStack align="center" gap={1.5}>
            <Tag className="h-4 w-4 text-accent" />
            <Text size="sm" weight="semibold">
              {card.title}
            </Text>
          </HStack>
          {isBatch ? (
            <Badge variant="info" label={`共 ${items.length} 笔`} />
          ) : (
            <Text size="sm" weight="semibold" hasTabularNumbers>
              ¥{single?.amountYuan ?? "0"}
            </Text>
          )}
        </HStack>

        <VStack gap={2}>
          {items.map((it) => (
            <ClassifyConfirmItemRow
              key={it.key}
              item={it}
              choice={selected[it.key] ?? "daily"}
              project={projects[it.key] ?? ""}
              adjustedAmount={adjustedAmounts[it.key] ?? ""}
              note={notes[it.key] ?? ""}
              showExplain={Boolean(expanded[it.key])}
              showSingleEntFields={!isBatch}
              ent={ent}
              onChoiceChange={(v) => setSelected((p) => ({ ...p, [it.key]: v }))}
              onProjectChange={(v) => setProjects((p) => ({ ...p, [it.key]: v }))}
              onAdjustedAmountChange={(v) => setAdjustedAmounts((p) => ({ ...p, [it.key]: v }))}
              onNoteChange={(v) => setNotes((p) => ({ ...p, [it.key]: v }))}
              onToggleExplain={() => setExpanded((p) => ({ ...p, [it.key]: !p[it.key] }))}
              onEntChange={setEnt}
              onInspect={inspect}
              onSelectInvoice={onInspectInvoice}
            />
          ))}
        </VStack>

        <HStack>
          <Button
            variant="primary"
            size="sm"
            label={buildSubmitLabel(isBatch, keepCount, excludeCount)}
            onClick={handleSubmit}
          />
        </HStack>
      </VStack>
    </Card>
  );
}
