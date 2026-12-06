import { Badge } from "@astryxdesign/core/Badge";
import { Card } from "@astryxdesign/core/Card";
import { HStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { AtSign, ReceiptText, X } from "lucide-react";
import type { InvoiceCategory, InvoiceRow, InvoiceStatus } from "../types/agui";

const CATEGORY_LABEL: Record<InvoiceCategory, string> = {
  daily: "日常",
  travel: "差旅",
  entertainment: "招待",
  needs_review: "待归类",
};

const STATUS_BADGE: Partial<
  Record<InvoiceStatus, { label: string; variant: "neutral" | "warning" | "info" }>
> = {
  skipped_duplicate: { label: "已排除", variant: "neutral" },
  duplicate_suspected: { label: "疑似重复", variant: "warning" },
  submitted: { label: "已提交", variant: "info" },
};

interface InvoiceMentionMenuProps {
  invoices: InvoiceRow[];
  query: string;
  selectedIndex: number;
  onSelect: (row: InvoiceRow) => void;
  onHover: (index: number) => void;
}

function MentionOptionRow({
  row,
  active,
  onHover,
  onSelect,
}: {
  row: InvoiceRow;
  active: boolean;
  onHover: () => void;
  onSelect: () => void;
}) {
  const isExcluded = row.status === "skipped_duplicate";
  const statusPill = STATUS_BADGE[row.status];
  return (
    <button
      type="button"
      aria-current={active ? "true" : undefined}
      onMouseEnter={onHover}
      onMouseDown={(e) => {
        e.preventDefault();
        onSelect();
      }}
      className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition-colors ${
        active ? "bg-accent-muted text-primary" : "text-primary hover:bg-muted"
      } ${isExcluded ? "opacity-60" : ""}`}
    >
      <div className="min-w-0 flex-1">
        <HStack align="center" gap={1.5}>
          <ReceiptText
            className={`h-3.5 w-3.5 shrink-0 ${active ? "text-accent" : "text-secondary"}`}
          />
          <span className={`truncate text-xs font-medium ${isExcluded ? "line-through" : ""}`}>
            {row.vendor}
          </span>
          <Badge variant="neutral" label={CATEGORY_LABEL[row.category]} />
          {statusPill && <Badge variant={statusPill.variant} label={statusPill.label} />}
        </HStack>
        <p className="mt-0.5 truncate pl-5 text-[11px] text-secondary">
          {row.serviceDate}
          {row.description ? ` · ${row.description}` : ""}
          {row.invoiceNumber ? ` · #${row.invoiceNumber.slice(-6)}` : ""}
        </p>
      </div>
      <span
        className={`shrink-0 text-xs font-semibold tabular-nums ${isExcluded ? "text-secondary line-through" : "text-primary"}`}
      >
        ¥{row.amountYuan}
      </span>
    </button>
  );
}

export function InvoiceMentionMenu({
  invoices,
  query,
  selectedIndex,
  onSelect,
  onHover,
}: InvoiceMentionMenuProps) {
  return (
    <div aria-label="提及票据列表" className="absolute right-0 bottom-full left-0 z-20 mb-2">
      <Card padding={0} elevation="high">
        <div className="max-h-64 overflow-y-auto p-1.5">
          {invoices.length === 0 ? (
            <div className="px-3 py-4 text-center">
              <Text size="xsm" color="secondary">
                {query ? `未找到匹配「${query}」的票据` : "当前批次暂无票据，可先同步或上传"}
              </Text>
            </div>
          ) : (
            invoices.map((row, idx) => (
              <MentionOptionRow
                key={row.id}
                row={row}
                active={idx === selectedIndex}
                onHover={() => onHover(idx)}
                onSelect={() => onSelect(row)}
              />
            ))
          )}
        </div>

        <div className="flex items-center justify-between border-t border-border bg-muted px-3 py-1.5">
          <HStack align="center" gap={1}>
            <AtSign className="h-3 w-3 text-secondary" />
            <Text size="xsm" color="secondary">
              输入商户、金额、日期或描述筛选
            </Text>
          </HStack>
          <Text size="xsm" color="secondary">
            ↑↓ 选择 · Enter/Tab 插入 · Esc 关闭
          </Text>
        </div>
      </Card>
    </div>
  );
}

export function MentionedInvoicesBar({
  invoices,
  onInspect,
  onRemove,
}: {
  invoices: InvoiceRow[];
  onInspect: (id: string) => void;
  onRemove: (id: string) => void;
}) {
  if (invoices.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5 border-b border-border px-3 pt-2 pb-1.5">
      {invoices.map((row) => (
        <span
          key={row.id}
          className="inline-flex items-center gap-1.5 rounded-full border border-border bg-accent-muted py-0.5 pr-1.5 pl-2.5 text-xs font-medium text-accent"
        >
          <button
            type="button"
            onClick={() => onInspect(row.id)}
            title="点击在右侧查看该票据"
            className="inline-flex items-center gap-1 hover:underline"
          >
            <span>@{row.vendor}</span>
            <span className="tabular-nums opacity-80">¥{row.amountYuan}</span>
          </button>
          <button
            type="button"
            onClick={() => onRemove(row.id)}
            title="移除引用"
            className="rounded-full p-0.5 text-accent hover:bg-surface"
          >
            <X className="h-2.5 w-2.5" />
          </button>
        </span>
      ))}
    </div>
  );
}
