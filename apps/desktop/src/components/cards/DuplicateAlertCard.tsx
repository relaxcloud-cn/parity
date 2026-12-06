import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { AlertTriangle, Eye } from "lucide-react";
import { useState } from "react";
import { type DuplicateCardItem, extractDuplicateItems } from "../../lib/cardParsers";
import { useWorkbenchStore } from "../../lib/useWorkbenchStore";
import type { AgUiCard, CardAction } from "../../types/agui";

interface Props {
  card: AgUiCard;
  onAction: (action: CardAction, label: string) => void;
  onInspectInvoice: (id: string) => void;
}

type Decision = "skip_duplicate" | "keep_reimburse";

export function DuplicateAlertCard({ card, onAction, onInspectInvoice }: Props) {
  const openOriginalPreview = useWorkbenchStore((s) => s.openOriginalPreview);
  const items = extractDuplicateItems(card);
  const isBatch = items.length > 1;
  const [decisions, setDecisions] = useState<Record<string, Decision>>(() =>
    Object.fromEntries(items.map((it) => [it.key, "skip_duplicate" as Decision])),
  );

  const inspect = (it: DuplicateCardItem) => {
    if (it.inspectIds.length === 0) return;
    if (it.inspectIds[0]) onInspectInvoice(it.inspectIds[0]);
    openOriginalPreview(it.inspectIds);
  };

  const skipCount = items.filter(
    (it) => (decisions[it.key] ?? "skip_duplicate") === "skip_duplicate",
  ).length;
  const keepCount = items.length - skipCount;
  const setAll = (val: Decision) =>
    setDecisions(Object.fromEntries(items.map((it) => [it.key, val])));

  const submitBatch = () => {
    const rows = items.map((it) => ({
      invoiceId: it.invoiceId,
      decision: decisions[it.key] ?? "skip_duplicate",
    }));
    const skipIds = rows.filter((r) => r.decision === "skip_duplicate").map((r) => r.invoiceId);
    const keepIds = rows.filter((r) => r.decision === "keep_reimburse").map((r) => r.invoiceId);
    onAction(
      {
        card_id: card.card_id,
        action: "resolve_duplicates_batch",
        payload: { decisions: rows, skipIds, keepIds },
      },
      `已批量处理 ${items.length} 笔（排除 ${skipIds.length} / 保留 ${keepIds.length}）`,
    );
  };

  const first = items[0];
  const submitSingle = (action: Decision, label: string) =>
    onAction(
      { card_id: card.card_id, action, payload: { invoiceId: first?.invoiceId ?? "" } },
      label,
    );

  return (
    <Card padding={4} elevation="low" style={{ borderLeft: "3px solid var(--color-warning)" }}>
      <VStack gap={3}>
        <HStack justify="between" align="center" gap={2} wrap="wrap">
          <HStack align="center" gap={1.5} className="min-w-0">
            <AlertTriangle className="h-4 w-4 shrink-0 text-warning" />
            <Text size="sm" weight="semibold">
              {card.title}
            </Text>
          </HStack>
          <HStack align="center" gap={1.5}>
            {isBatch && (
              <>
                <Button
                  variant="secondary"
                  size="sm"
                  label="全排除"
                  onClick={() => setAll("skip_duplicate")}
                />
                <Button
                  variant="secondary"
                  size="sm"
                  label="全保留"
                  onClick={() => setAll("keep_reimburse")}
                />
              </>
            )}
            <Badge variant="warning" label={isBatch ? `共 ${items.length} 笔` : "防重拦截"} />
          </HStack>
        </HStack>

        <VStack gap={2}>
          {items.map((it) => {
            const dec = decisions[it.key] ?? "skip_duplicate";
            return (
              <Card key={it.key} padding={3} variant="muted">
                <VStack gap={1.5}>
                  {isBatch && (
                    <HStack justify="between" align="center" gap={2} wrap="wrap">
                      <Text size="xsm" weight="semibold">
                        {it.title}
                      </Text>
                      <HStack align="center" gap={1.5}>
                        {it.inspectIds.length > 0 && (
                          <Button
                            variant="ghost"
                            size="sm"
                            label="原件"
                            icon={<Eye className="h-3 w-3" />}
                            onClick={() => inspect(it)}
                          />
                        )}
                        <SegmentedControl
                          label={`${it.title}处理`}
                          value={dec}
                          onChange={(v) => setDecisions((p) => ({ ...p, [it.key]: v as Decision }))}
                          size="sm"
                        >
                          <SegmentedControlItem value="skip_duplicate" label="排除" />
                          <SegmentedControlItem value="keep_reimburse" label="保留" />
                        </SegmentedControl>
                      </HStack>
                    </HStack>
                  )}
                  <HStack gap={2} align="start">
                    <span className="w-14 shrink-0">
                      <Text size="xsm" color="secondary">
                        当前票据
                      </Text>
                    </span>
                    <Text size="xsm" hasTabularNumbers>
                      {it.candidateLine}
                    </Text>
                  </HStack>
                  <HStack gap={2} align="center" wrap="wrap">
                    <span className="w-14 shrink-0">
                      <Text size="xsm" color="secondary">
                        历史已报
                      </Text>
                    </span>
                    <Badge variant="warning" label={it.matchedBadge} />
                    <Text size="xsm">{it.matchedTitle}</Text>
                  </HStack>
                  {it.matchedReason && (
                    <span className="text-warning">
                      <Text size="xsm" color="inherit">
                        {it.matchedReason}
                      </Text>
                    </span>
                  )}
                </VStack>
              </Card>
            );
          })}
        </VStack>

        <HStack align="center" gap={2} wrap="wrap">
          {isBatch ? (
            <Button
              variant="primary"
              size="sm"
              label={`确认处理这 ${items.length} 笔（排除 ${skipCount} / 保留 ${keepCount}）`}
              onClick={submitBatch}
            />
          ) : (
            <>
              <Button
                variant="primary"
                size="sm"
                label="排除（已报销）"
                onClick={() => submitSingle("skip_duplicate", "已排除重复票据")}
              />
              <Button
                variant="secondary"
                size="sm"
                label="仍需报销"
                onClick={() => submitSingle("keep_reimburse", "已确认为可报销")}
              />
              {first && first.inspectIds.length > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  label="查看原件"
                  icon={<Eye className="h-3.5 w-3.5" />}
                  onClick={() => inspect(first)}
                />
              )}
            </>
          )}
        </HStack>
      </VStack>
    </Card>
  );
}
