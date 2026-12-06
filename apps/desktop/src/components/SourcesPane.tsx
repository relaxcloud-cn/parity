import { Badge } from "@astryxdesign/core/Badge";
import { Card } from "@astryxdesign/core/Card";
import { Divider } from "@astryxdesign/core/Divider";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { ReceiptText } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { type LedgerFilter, useWorkbenchStore } from "../lib/useWorkbenchStore";
import type { InvoiceRow } from "../types/agui";
import { ExcludedInvoicesDrawer } from "./ExcludedInvoicesDrawer";
import { SourceContextMenu, type SourceContextMenuState } from "./SourceContextMenu";
import { SourceInvoiceRow } from "./SourceInvoiceRow";
import { SourcesActionBar } from "./SourcesActionBar";
import { fmtCents, parseCents } from "./sheets/sheetFormat";

function matchesFilter(row: InvoiceRow, filter: LedgerFilter): boolean {
  if (filter === "all") return true;
  if (filter === "duplicate") return row.status === "duplicate_suspected";
  if (filter === "confirmed") return row.status === "confirmed" || row.status === "submitted";
  return row.status === "pending" || row.status === "needs_input";
}

export function SourcesPane() {
  const {
    invoices,
    filter,
    setFilter,
    selectInvoice,
    openInvoiceSheet,
    openOriginalPreview,
    requestMentionInvoice,
    updateInvoice,
  } = useWorkbenchStore(
    useShallow((s) => ({
      invoices: s.invoices,
      filter: s.filter,
      setFilter: s.setFilter,
      selectInvoice: s.selectInvoice,
      openInvoiceSheet: s.openInvoiceSheet,
      openOriginalPreview: s.openOriginalPreview,
      requestMentionInvoice: s.requestMentionInvoice,
      updateInvoice: s.updateInvoice,
    })),
  );
  const [ctxMenu, setCtxMenu] = useState<SourceContextMenuState | null>(null);
  const {
    activeInvoices,
    excludedInvoices,
    visible,
    billableCount,
    readyCount,
    confirmedCents,
    submittedCents,
    reimbursableCents,
  } = useMemo(() => {
    const active = invoices.filter((r) => r.status !== "skipped_duplicate");
    const excluded = invoices.filter((r) => r.status === "skipped_duplicate");
    const vis = active.filter((r) => matchesFilter(r, filter));
    const billable = active.filter((r) => r.role !== "uninvoiced_expense");
    const confirmed = billable.filter((r) => r.status === "confirmed");
    const submitted = billable.filter((r) => r.status === "submitted");
    const cCents = confirmed.reduce((s, r) => s + parseCents(r.amountYuan), 0);
    const sCents = submitted.reduce((s, r) => s + parseCents(r.amountYuan), 0);
    return {
      activeInvoices: active,
      excludedInvoices: excluded,
      visible: vis,
      billableCount: billable.length,
      readyCount: confirmed.length + submitted.length,
      confirmedCents: cCents,
      submittedCents: sCents,
      reimbursableCents: cCents + sCents,
    };
  }, [invoices, filter]);

  const handleContextMenu = useCallback(
    (e: React.MouseEvent, row: InvoiceRow) => {
      e.preventDefault();
      selectInvoice(row.id);
      setCtxMenu({ row, x: e.clientX, y: e.clientY });
    },
    [selectInvoice],
  );

  const handleQuickConfirm = useCallback(
    (id: string) => {
      selectInvoice(id);
      void updateInvoice({ id, status: "confirmed" });
    },
    [selectInvoice, updateInvoice],
  );

  return (
    <Card padding={0} height="100%" elevation="low">
      <VStack height="100%" style={{ contain: "layout style paint" }}>
        <HStack hAlign="between" vAlign="center" paddingInline={4} paddingBlock={3}>
          <HStack vAlign="center" gap={2}>
            <ReceiptText size={16} />
            <Text type="label" weight="semibold">
              票据清单
            </Text>
          </HStack>
          <Badge variant="neutral" label={`共 ${activeInvoices.length} 份`} />
        </HStack>

        <Divider />
        <SourcesActionBar />
        <Divider />

        <VStack paddingInline={3} paddingBlock={2}>
          <SegmentedControl
            label="票据筛选"
            size="sm"
            layout="fill"
            value={filter}
            onChange={(val) => setFilter(val as LedgerFilter)}
          >
            <SegmentedControlItem value="all" label="全部" />
            <SegmentedControlItem value="pending" label="待核验" />
            <SegmentedControlItem value="duplicate" label="疑似重复" />
            <SegmentedControlItem value="confirmed" label="可报销" />
          </SegmentedControl>
        </VStack>

        <Divider />

        <VStack gap={2} padding={3} isScrollable style={{ flex: 1 }}>
          {visible.length === 0 && (
            <EmptyState
              isCompact
              title="暂无票据"
              description={
                excludedInvoices.length > 0 && filter === "all"
                  ? `当前无待报销票据（已自动收起 ${excludedInvoices.length} 份已排除重复票）`
                  : "点击上方「导入本地票据」或「同步邮箱」开始核验。"
              }
            />
          )}
          {visible.map((row) => (
            <SourceInvoiceRow
              key={row.id}
              row={row}
              onSelect={selectInvoice}
              onContextMenu={handleContextMenu}
              onMention={requestMentionInvoice}
              onOpenSheet={openInvoiceSheet}
              onQuickConfirm={handleQuickConfirm}
            />
          ))}
          <ExcludedInvoicesDrawer
            items={excludedInvoices}
            onSelect={selectInvoice}
            onRestore={handleQuickConfirm}
          />
        </VStack>

        <Divider />

        <VStack gap={1} paddingInline={4} paddingBlock={3}>
          <HStack hAlign="between" vAlign="center">
            <Text type="label" weight="medium">
              当前可报销总额
            </Text>
            <Text type="large" weight="semibold" hasTabularNumbers>
              ¥{fmtCents(reimbursableCents)}
            </Text>
          </HStack>
          <HStack hAlign="between" vAlign="center">
            <Text type="supporting" color="secondary" hasTabularNumbers>
              待提交 ¥{fmtCents(confirmedCents)}
              {submittedCents > 0 ? ` · 已提交 ¥${fmtCents(submittedCents)}` : ""}
            </Text>
            <Text type="supporting" color="secondary" hasTabularNumbers>
              {readyCount} / {billableCount} 份
            </Text>
          </HStack>
        </VStack>

        {ctxMenu && (
          <SourceContextMenu
            menu={ctxMenu}
            onClose={() => setCtxMenu(null)}
            onMention={requestMentionInvoice}
            onEdit={selectInvoice}
            onPreviewOriginal={(id) => openOriginalPreview(id)}
            onOpenSheet={(row) => openInvoiceSheet(row.category)}
            onChangeStatus={(id, status) => void updateInvoice({ id, status })}
            onChangeRole={(id, role) => void updateInvoice({ id, role })}
          />
        )}
      </VStack>
    </Card>
  );
}
