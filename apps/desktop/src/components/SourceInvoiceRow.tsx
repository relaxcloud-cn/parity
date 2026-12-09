import { Badge } from "@astryxdesign/core/Badge";
import { ClickableCard } from "@astryxdesign/core/ClickableCard";
import { ContextMenu } from "@astryxdesign/core/ContextMenu";
import { IconButton } from "@astryxdesign/core/IconButton";
import { MoreMenu } from "@astryxdesign/core/MoreMenu";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Text } from "@astryxdesign/core/Text";
import { AtSign } from "lucide-react";
import { memo, useMemo } from "react";
import { useWorkbenchStore } from "../lib/useWorkbenchStore";
import type { InvoiceCategory, InvoiceRole, InvoiceRow, InvoiceStatus } from "../types/agui";
import { buildInvoiceMenuItems } from "./SourceContextMenu";

const CATEGORY_LABEL: Record<InvoiceCategory, string> = {
  daily: "日常费用",
  travel: "差旅费用",
  entertainment: "业务招待费",
  needs_review: "待归类",
};

type DotVariant = "success" | "warning" | "error" | "accent" | "neutral";
type BadgeVariant = "neutral" | "info" | "success" | "warning" | "purple";

const STATUS_META: Record<
  InvoiceStatus,
  { label: string; dot: DotVariant; badge: BadgeVariant; highlightBadge: boolean }
> = {
  pending: { label: "待核验", dot: "neutral", badge: "neutral", highlightBadge: true },
  duplicate_suspected: {
    label: "疑似重复",
    dot: "warning",
    badge: "warning",
    highlightBadge: true,
  },
  skipped_duplicate: { label: "已排除", dot: "neutral", badge: "neutral", highlightBadge: false },
  needs_input: { label: "待补充", dot: "accent", badge: "info", highlightBadge: true },
  confirmed: { label: "可报销", dot: "success", badge: "success", highlightBadge: false },
  submitted: { label: "已提交", dot: "accent", badge: "purple", highlightBadge: true },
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
  onMention: (row: InvoiceRow) => void;
  onPreviewOriginal: (id: string) => void;
  onOpenSheet: (category: InvoiceCategory) => void;
  onChangeStatus: (id: string, status: InvoiceStatus) => void;
  onChangeRole: (id: string, role: InvoiceRole) => void;
  onReopenSubmitted: (row: InvoiceRow) => void;
  onReturnToInbox: (row: InvoiceRow) => void;
}

export const SourceInvoiceRow = memo(function SourceInvoiceRow({
  row,
  onSelect,
  onMention,
  onPreviewOriginal,
  onOpenSheet,
  onChangeStatus,
  onChangeRole,
  onReopenSubmitted,
  onReturnToInbox,
}: Props) {
  const selected = useWorkbenchStore((s) => s.selectedInvoiceId === row.id);
  const meta = STATUS_META[row.status];
  const pill = roleBadge(row);

  const menuItems = useMemo(
    () =>
      buildInvoiceMenuItems(row, {
        onMention,
        onPreviewOriginal,
        onOpenSheet: (target) => onOpenSheet(target.category),
        onChangeStatus,
        onChangeRole,
        onReopenSubmitted,
        onReturnToInbox,
      }),
    [
      row,
      onMention,
      onPreviewOriginal,
      onOpenSheet,
      onChangeStatus,
      onChangeRole,
      onReopenSubmitted,
      onReturnToInbox,
    ],
  );

  return (
    <ContextMenu items={menuItems} size="sm" menuWidth={210} label={`${row.vendor} 票据操作`}>
      <div className="group">
        <ClickableCard
          label={`${row.vendor} ¥${row.amountYuan}`}
          padding={3}
          variant="default"
          elevation="none"
          aria-current={selected ? "true" : undefined}
          style={
            selected
              ? {
                  backgroundColor: "var(--color-accent-muted)",
                  boxShadow: "inset 0 0 0 1.5px var(--color-accent)",
                }
              : undefined
          }
          onClick={() => onSelect(row.id)}
        >
          <VStack gap={1}>
            <HStack hAlign="between" vAlign="center" gap={2}>
              <HStack vAlign="center" gap={1.5} style={{ minWidth: 0 }}>
                <StatusDot variant={meta.dot} label={meta.label} />
                <Text type="label" weight="semibold" maxLines={1}>
                  {row.vendor}
                </Text>
                {pill && <Badge variant={pill.variant} label={pill.label} />}
              </HStack>
              <Text type="label" weight="semibold" hasTabularNumbers style={{ flexShrink: 0 }}>
                ¥{row.amountYuan}
              </Text>
            </HStack>

            <Text type="supporting" color="secondary" maxLines={1}>
              {row.expenseType && !row.description.startsWith(row.expenseType)
                ? `${row.expenseType} · ${row.description}`
                : row.description}
            </Text>

            <HStack hAlign="between" vAlign="center" gap={2} style={{ minHeight: 24 }}>
              <Text type="supporting" color="secondary" hasTabularNumbers maxLines={1}>
                {row.serviceDate} · {CATEGORY_LABEL[row.category]}
                {row.projectName ? ` · ${row.projectName}` : ""}
              </Text>

              <HStack vAlign="center" gap={0.5} style={{ flexShrink: 0 }}>
                {(row.extraAttachmentCount ?? 0) > 0 && (
                  <Badge variant="info" label={`+${row.extraAttachmentCount} 附件`} />
                )}
                {meta.highlightBadge && <Badge variant={meta.badge} label={meta.label} />}
                <div
                  onPointerDown={(e) => e.stopPropagation()}
                  onMouseUp={(e) => e.stopPropagation()}
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => e.stopPropagation()}
                  className={
                    selected
                      ? "flex items-center gap-0.5 opacity-100 transition-opacity"
                      : "flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
                  }
                >
                  <IconButton
                    size="sm"
                    variant="ghost"
                    label="在对话中 @ 提及"
                    tooltip="在对话中 @ 提及"
                    icon={<AtSign size={13} />}
                    onClick={(e) => {
                      e.stopPropagation();
                      onMention(row);
                    }}
                  />
                  <MoreMenu
                    items={menuItems}
                    size="sm"
                    variant="ghost"
                    label="更多票据操作"
                    placement="below"
                    alignment="end"
                    onOpenChange={(open) => {
                      if (open) onSelect(row.id);
                    }}
                  />
                </div>
              </HStack>
            </HStack>
          </VStack>
        </ClickableCard>
      </div>
    </ContextMenu>
  );
});
