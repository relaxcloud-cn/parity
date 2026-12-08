import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Check, CheckCircle2, Pencil, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { labelForHabitKey } from "../../lib/ruleTemplates";
import type { AgUiCard } from "../../types/agui";

export interface ProposedHabitChange {
  op: "upsert" | "delete" | "dismiss_suggestion";
  key: string;
  label?: string;
  content?: string;
  reason?: string;
}

interface HabitChangeProposalCardProps {
  card: AgUiCard;
  resolvedLabel?: string | undefined;
  draftOverrides?: Record<string, string> | undefined;
  onDraftChange?: ((key: string, content: string) => void) | undefined;
  onApply: (cardId: string, selected: ProposedHabitChange[]) => Promise<void>;
  onCancel: (cardId: string) => void;
  onSelectionChange?: (selected: ProposedHabitChange[]) => void;
}

function parseChanges(card: AgUiCard): ProposedHabitChange[] {
  const raw = card.payload.changes;
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is ProposedHabitChange => {
    if (!item || typeof item !== "object") return false;
    const rec = item as Record<string, unknown>;
    return typeof rec.op === "string" && typeof rec.key === "string";
  });
}

function opBadge(op: ProposedHabitChange["op"]): {
  text: string;
  variant: "error" | "neutral" | "info";
} {
  if (op === "delete") return { text: "删除", variant: "error" };
  if (op === "dismiss_suggestion") return { text: "忽略建议", variant: "neutral" };
  return { text: "新增 / 更新", variant: "info" };
}

function HabitChangeRow({
  item,
  checked,
  currentText,
  isEditing,
  onToggle,
  onToggleEdit,
  onChangeText,
}: {
  item: ProposedHabitChange;
  checked: boolean;
  currentText: string;
  isEditing: boolean;
  onToggle: () => void;
  onToggleEdit: () => void;
  onChangeText: (val: string) => void;
}) {
  const badge = opBadge(item.op);
  const title = item.label?.trim() || labelForHabitKey(item.key);
  const isUpsert = item.op === "upsert";

  return (
    <Card
      padding={3}
      variant={checked ? "muted" : "default"}
      style={{
        opacity: checked ? 1 : 0.6,
        boxShadow: checked ? "inset 0 0 0 1px var(--color-accent)" : undefined,
      }}
    >
      <div className="flex items-start gap-2.5 text-xs">
        <CheckboxInput
          label={`应用 ${title}`}
          isLabelHidden
          size="sm"
          value={checked}
          onChange={onToggle}
        />
        <div className="min-w-0 flex-1">
          <HStack justify="between" align="center" gap={1.5} wrap="wrap">
            <HStack align="center" gap={1.5} wrap="wrap">
              <Badge variant={badge.variant} label={badge.text} />
              <Text size="xsm" weight="medium">
                {title}
              </Text>
            </HStack>
            {isUpsert && (
              <Button
                variant="ghost"
                size="sm"
                label={isEditing ? "完成" : "编辑"}
                icon={<Pencil className="h-3 w-3" />}
                onClick={onToggleEdit}
              />
            )}
          </HStack>

          {isUpsert && isEditing ? (
            <textarea
              rows={3}
              value={currentText}
              onChange={(e) => onChangeText(e.target.value)}
              className="mt-1.5 w-full resize-y rounded-lg border border-accent bg-card px-2.5 py-1.5 text-xs leading-relaxed text-primary outline-none focus:border-accent"
            />
          ) : (
            currentText && <p className="mt-1 leading-relaxed text-secondary">{currentText}</p>
          )}

          {item.reason && <p className="mt-0.5 text-[11px] text-secondary">原因：{item.reason}</p>}
        </div>
      </div>
    </Card>
  );
}

export function HabitChangeProposalCard({
  card,
  resolvedLabel,
  draftOverrides,
  onDraftChange,
  onApply,
  onCancel,
  onSelectionChange,
}: HabitChangeProposalCardProps) {
  const changes = useMemo(() => parseChanges(card), [card]);
  const summary =
    typeof card.payload.summary === "string" ? card.payload.summary : "请确认以下报销记忆调整";
  const [selectedIdx, setSelectedIdx] = useState<Set<number>>(
    () => new Set(changes.map((_, idx) => idx)),
  );
  const [drafts, setDrafts] = useState<Record<number, string>>(() =>
    Object.fromEntries(changes.map((c, idx) => [idx, c.content ?? ""])),
  );
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const chosen = useMemo(
    () =>
      changes
        .map((item, idx) => {
          if (item.op !== "upsert") return item;
          const external = draftOverrides?.[item.key];
          const edited = typeof external === "string" ? external : drafts[idx];
          return typeof edited === "string" ? { ...item, content: edited } : item;
        })
        .filter((_, idx) => selectedIdx.has(idx)),
    [changes, draftOverrides, drafts, selectedIdx],
  );

  useEffect(() => {
    if (!onSelectionChange) return;
    if (resolvedLabel) {
      onSelectionChange([]);
      return;
    }
    onSelectionChange(chosen);
  }, [chosen, onSelectionChange, resolvedLabel]);

  if (resolvedLabel) {
    return (
      <Card padding={2} variant="muted">
        <HStack align="center" gap={1.5}>
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-success" />
          <Text size="xsm" color="secondary">
            {resolvedLabel}
          </Text>
        </HStack>
      </Card>
    );
  }

  const toggle = (idx: number) => {
    setSelectedIdx((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const handleConfirm = async () => {
    if (chosen.length === 0) {
      onCancel(card.card_id);
      return;
    }
    setBusy(true);
    try {
      await onApply(card.card_id, chosen);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card
      padding={4}
      variant="default"
      elevation="low"
      style={{ borderLeft: "3px solid var(--color-accent)" }}
    >
      <VStack gap={3}>
        <VStack gap={0.5}>
          <Text size="sm" weight="semibold">
            {card.title}
          </Text>
          <Text size="xsm" color="secondary">
            {summary}
          </Text>
        </VStack>

        <VStack gap={2}>
          {changes.map((item, idx) => {
            const externalText = draftOverrides?.[item.key];
            const currentText =
              typeof externalText === "string" ? externalText : (drafts[idx] ?? item.content ?? "");
            return (
              <HabitChangeRow
                key={`${item.op}_${item.key}_${idx}`}
                item={item}
                checked={selectedIdx.has(idx)}
                currentText={currentText}
                isEditing={editingIdx === idx}
                onToggle={() => toggle(idx)}
                onToggleEdit={() => setEditingIdx(editingIdx === idx ? null : idx)}
                onChangeText={(val) => {
                  setDrafts((prev) => ({ ...prev, [idx]: val }));
                  onDraftChange?.(item.key, val);
                }}
              />
            );
          })}
        </VStack>

        <HStack justify="end" align="center" gap={2}>
          <Button
            variant="ghost"
            size="sm"
            isDisabled={busy}
            label="暂不应用"
            icon={<X className="h-3.5 w-3.5" />}
            onClick={() => onCancel(card.card_id)}
          />
          <Button
            variant="primary"
            size="sm"
            isDisabled={busy}
            label={chosen.length > 0 ? `确认应用（${chosen.length} 项）` : "取消"}
            icon={<Check className="h-3.5 w-3.5" />}
            onClick={() => void handleConfirm()}
          />
        </HStack>
      </VStack>
    </Card>
  );
}
