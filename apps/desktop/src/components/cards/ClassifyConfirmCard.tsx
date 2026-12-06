import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Eye, Tag } from "lucide-react";
import { useState } from "react";
import { extractClassifyItems } from "../../lib/cardParsers";
import { useWorkbenchStore } from "../../lib/useWorkbenchStore";
import type { AgUiCard, CardAction, InvoiceCategory } from "../../types/agui";

interface Props {
  card: AgUiCard;
  onAction: (action: CardAction, label: string) => void;
  onInspectInvoice?: (id: string) => void;
}

const CATEGORIES: { value: InvoiceCategory; label: string }[] = [
  { value: "daily", label: "日常" },
  { value: "travel", label: "差旅" },
  { value: "entertainment", label: "招待" },
];

export function ClassifyConfirmCard({ card, onAction, onInspectInvoice }: Props) {
  const invoices = useWorkbenchStore((s) => s.invoices);
  const openOriginalPreview = useWorkbenchStore((s) => s.openOriginalPreview);
  const items = extractClassifyItems(card, invoices);
  const isBatch = items.length > 1;
  const [selected, setSelected] = useState<Record<string, InvoiceCategory>>(() =>
    Object.fromEntries(items.map((it) => [it.key, it.suggested])),
  );
  const [projects, setProjects] = useState<Record<string, string>>(() =>
    Object.fromEntries(items.map((it) => [it.key, it.projectName])),
  );
  const [ent, setEnt] = useState({ location: "", purpose: "" });

  const inspect = (id: string) => {
    if (!id) return;
    onInspectInvoice?.(id);
    openOriginalPreview([id]);
  };

  const handleSubmit = () => {
    const single = items[0];
    if (!isBatch && single) {
      const cat = selected[single.key] ?? "daily";
      const label = CATEGORIES.find((c) => c.value === cat)?.label ?? "已确认";
      onAction(
        {
          card_id: card.card_id,
          action: "confirm_classify",
          payload: { invoiceId: single.invoiceId, category: cat, ...ent },
        },
        `已归入${label}费用`,
      );
      return;
    }
    const resolved = items.map((it) => {
      const proj = (projects[it.key] ?? "").trim();
      return {
        invoiceId: it.invoiceId,
        category: selected[it.key] ?? "daily",
        ...(proj ? { projectName: proj } : {}),
      };
    });
    onAction(
      { card_id: card.card_id, action: "confirm_classify_batch", payload: { items: resolved } },
      `已批量归类 ${items.length} 笔票据`,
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
          {items.map((it) => {
            const cat = selected[it.key] ?? "daily";
            return (
              <Card key={it.key} padding={3} variant="muted">
                <VStack gap={1.5}>
                  <HStack justify="between" align="center" gap={2} wrap="wrap">
                    <HStack align="center" gap={1.5} className="min-w-0">
                      <button
                        type="button"
                        onClick={() => it.invoiceId && onInspectInvoice?.(it.invoiceId)}
                        className="truncate text-left hover:text-accent"
                      >
                        <Text size="xsm" weight="semibold">
                          {it.vendor}
                        </Text>
                      </button>
                      <Text size="xsm" weight="semibold" hasTabularNumbers>
                        ¥{it.amountYuan}
                      </Text>
                      {it.invoiceId && (
                        <Button
                          variant="ghost"
                          size="sm"
                          label="原件"
                          icon={<Eye className="h-3 w-3" />}
                          onClick={() => inspect(it.invoiceId)}
                        />
                      )}
                    </HStack>
                    <SegmentedControl
                      label={`${it.vendor}分类`}
                      value={cat}
                      onChange={(v) =>
                        setSelected((p) => ({ ...p, [it.key]: v as InvoiceCategory }))
                      }
                      size="sm"
                    >
                      {CATEGORIES.map((c) => (
                        <SegmentedControlItem key={c.value} value={c.value} label={c.label} />
                      ))}
                    </SegmentedControl>
                  </HStack>
                  <Text size="xsm" color="secondary" hasTabularNumbers>
                    {it.date}
                    {it.description ? ` · ${it.description}` : ""}
                  </Text>
                  {cat === "travel" && (
                    <TextInput
                      label="归属项目"
                      isLabelHidden
                      size="sm"
                      value={projects[it.key] ?? ""}
                      onChange={(v) => setProjects((p) => ({ ...p, [it.key]: v }))}
                      placeholder="归属项目（差旅必填，如：XX项目）"
                    />
                  )}
                  {!isBatch && cat === "entertainment" && (
                    <div className="grid grid-cols-2 gap-2">
                      <TextInput
                        label="招待地点"
                        isLabelHidden
                        size="sm"
                        value={ent.location}
                        onChange={(v) => setEnt((p) => ({ ...p, location: v }))}
                        placeholder="招待地点"
                      />
                      <TextInput
                        label="招待事由"
                        isLabelHidden
                        size="sm"
                        value={ent.purpose}
                        onChange={(v) => setEnt((p) => ({ ...p, purpose: v }))}
                        placeholder="招待事由"
                      />
                    </div>
                  )}
                </VStack>
              </Card>
            );
          })}
        </VStack>

        <HStack>
          <Button
            variant="primary"
            size="sm"
            label={isBatch ? `确认归类并入账（${items.length} 笔）` : "确认归类并入账"}
            onClick={handleSubmit}
          />
        </HStack>
      </VStack>
    </Card>
  );
}
