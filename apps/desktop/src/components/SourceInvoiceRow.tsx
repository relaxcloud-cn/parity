import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Text } from "@astryxdesign/core/Text";
import { AtSign, Check, FileSpreadsheet, SlidersHorizontal } from "lucide-react";
import { memo } from "react";
import { useWorkbenchStore } from "../lib/useWorkbenchStore";
import type { InvoiceCategory, InvoiceRow, InvoiceStatus } from "../types/agui";

const CATEGORY_LABEL: Record<InvoiceCategory, string> = {
  daily: "日常费用",
  travel: "差旅费用",
  entertainment: "业务招待费",
  needs_review: "待归类",
};

type DotVariant = "success" | "warning" | "error" | "accent" | "neutral";
type BadgeVariant = "neutral" | "info" | "success" | "warning" | "purple";

const STATUS_META: Record<InvoiceStatus, { label: string; dot: DotVariant; badge: BadgeVariant }> =
  {
    pending: { label: "待核验", dot: "neutral", badge: "neutral" },
    duplicate_suspected: { label: "疑似重复", dot: "warning", badge: "warning" },
    skipped_duplicate: { label: "已排除", dot: "neutral", badge: "neutral" },
    needs_input: { label: "待补充", dot: "accent", badge: "info" },
    confirmed: { label: "可报销", dot: "success", badge: "success" },
    submitted: { label: "已提交", dot: "accent", badge: "purple" },
  };

function roleBadge(row: InvoiceRow): { label: string; variant: BadgeVariant } | null {
  if (row.role === "substitute") {
    return { label: row.substituteLinked ? "替票冲抵" : "替票", variant: "purple" };
  }
  if (row.role === "uninvoiced_expense") {
    return {
      label: row.substituteLinked ? "已配替票" : "无票待替",
      variant: row.substituteLinked ? "neutral" : "warning",
    };
  }
  return null;
}

interface Props {
  row: InvoiceRow;
  onSelect: (id: string) => void;
  onContextMenu: (e: React.MouseEvent, row: InvoiceRow) => void;
  onMention: (row: InvoiceRow) => void;
  onOpenSheet: (category: InvoiceCategory) => void;
  onQuickConfirm: (id: string) => void;
}

export const SourceInvoiceRow = memo(function SourceInvoiceRow({
  row,
  onSelect,
  onContextMenu,
  onMention,
  onOpenSheet,
  onQuickConfirm,
}: Props) {
  const selected = useWorkbenchStore((s) => s.selectedInvoiceId === row.id);
  const meta = STATUS_META[row.status];
  const canQuickConfirm = row.status !== "confirmed" && row.status !== "submitted";
  const pill = roleBadge(row);

  return (
    <div onContextMenu={(e) => onContextMenu(e, row)}>
      <Card
        padding={3}
        variant={selected ? "blue" : "default"}
        elevation={selected ? "low" : "none"}
      >
        <VStack gap={1.5}>
          <button
            type="button"
            onClick={() => onSelect(row.id)}
            style={{
              width: "100%",
              textAlign: "left",
              background: "none",
              border: 0,
              padding: 0,
              cursor: "pointer",
            }}
          >
            <VStack gap={1.5}>
              <HStack hAlign="between" vAlign="center" gap={2}>
                <HStack vAlign="center" gap={1.5} style={{ minWidth: 0 }}>
                  <StatusDot variant={meta.dot} label={meta.label} />
                  <Text type="label" weight="medium" maxLines={1}>
                    {row.vendor}
                  </Text>
                  {pill && <Badge variant={pill.variant} label={pill.label} />}
                </HStack>
                <Text type="label" weight="semibold" hasTabularNumbers>
                  ¥{row.amountYuan}
                </Text>
              </HStack>

              <Text type="supporting" color="secondary" maxLines={1}>
                {row.description}
              </Text>

              <HStack hAlign="between" vAlign="center" gap={2}>
                <Text type="supporting" color="secondary" hasTabularNumbers maxLines={1}>
                  {row.serviceDate} · {CATEGORY_LABEL[row.category]}
                  {row.projectName ? ` · ${row.projectName}` : ""}
                </Text>
                <Badge variant={meta.badge} label={meta.label} />
              </HStack>
            </VStack>
          </button>

          {selected && (
            <HStack gap={1.5} wrap="wrap" paddingBlockStart={1}>
              <Button
                size="sm"
                variant="ghost"
                label="提及"
                icon={<AtSign size={12} />}
                onClick={(e) => {
                  e.stopPropagation();
                  onMention(row);
                }}
              />
              <Button
                size="sm"
                variant="ghost"
                label="贴票单"
                icon={<FileSpreadsheet size={12} />}
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenSheet(row.category);
                }}
              />
              {canQuickConfirm ? (
                <Button
                  size="sm"
                  variant="secondary"
                  label="确认报销"
                  icon={<Check size={12} />}
                  onClick={(e) => {
                    e.stopPropagation();
                    onQuickConfirm(row.id);
                  }}
                />
              ) : (
                <Button
                  size="sm"
                  variant="ghost"
                  label="编辑归类"
                  icon={<SlidersHorizontal size={12} />}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelect(row.id);
                  }}
                />
              )}
            </HStack>
          )}
        </VStack>
      </Card>
    </div>
  );
});
