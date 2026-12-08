import { Badge } from "@astryxdesign/core/Badge";
import { Card } from "@astryxdesign/core/Card";
import { Divider } from "@astryxdesign/core/Divider";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { ReceiptText } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useCallback, useMemo } from "react";
import { useShallow } from "zustand/react/shallow";
import { reopenFeishuApproval } from "../lib/approvalApi";
import { returnInvoicesToInbox } from "../lib/inboxApi";
import { type LedgerFilter, useWorkbenchStore } from "../lib/useWorkbenchStore";
import type { InvoiceRole, InvoiceRow, InvoiceStatus } from "../types/agui";
import { ExcludedInvoicesDrawer } from "./ExcludedInvoicesDrawer";
import { SourceInvoiceRow } from "./SourceInvoiceRow";
import { SourcesActionBar } from "./SourcesActionBar";
import { fmtCents, parseCents } from "./sheets/sheetFormat";
import { CountUp } from "./ui/CountUp";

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
    hydrateFromBackend,
    setInboxCount,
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
      hydrateFromBackend: s.hydrateFromBackend,
      setInboxCount: s.setInboxCount,
    })),
  );
  const reduced = useReducedMotion();

  const {
    activeInvoices,
    excludedInvoices,
    visible,
    pendingCount,
    duplicateCount,
    billableCount,
    readyCount,
    confirmedCents,
    submittedCents,
    reimbursableCents,
  } = useMemo(() => {
    const active = invoices.filter((r) => r.status !== "skipped_duplicate");
    const excluded = invoices.filter((r) => r.status === "skipped_duplicate");
    const vis = active.filter((r) => matchesFilter(r, filter));
    const pending = active.filter((r) => r.status === "pending" || r.status === "needs_input");
    const duplicate = active.filter((r) => r.status === "duplicate_suspected");
    const billable = active.filter((r) => r.role !== "uninvoiced_expense");
    const confirmed = billable.filter((r) => r.status === "confirmed");
    const submitted = billable.filter((r) => r.status === "submitted");
    const cCents = confirmed.reduce((s, r) => s + parseCents(r.amountYuan), 0);
    const sCents = submitted.reduce((s, r) => s + parseCents(r.amountYuan), 0);
    return {
      activeInvoices: active,
      excludedInvoices: excluded,
      visible: vis,
      pendingCount: pending.length,
      duplicateCount: duplicate.length,
      billableCount: billable.length,
      readyCount: confirmed.length + submitted.length,
      confirmedCents: cCents,
      submittedCents: sCents,
      reimbursableCents: cCents + sCents,
    };
  }, [invoices, filter]);

  const handleChangeStatus = useCallback(
    (id: string, status: InvoiceStatus) => {
      void updateInvoice({ id, status });
    },
    [updateInvoice],
  );

  const handleChangeRole = useCallback(
    (id: string, role: InvoiceRole) => {
      void updateInvoice({ id, role });
    },
    [updateInvoice],
  );

  const handlePreviewOriginal = useCallback(
    (id: string) => {
      openOriginalPreview(id);
    },
    [openOriginalPreview],
  );

  const handleRestore = useCallback(
    (id: string) => {
      selectInvoice(id);
      void updateInvoice({ id, status: "confirmed" });
    },
    [selectInvoice, updateInvoice],
  );

  const handleReopenSubmitted = useCallback(
    (row: InvoiceRow) => {
      void reopenFeishuApproval({ invoiceIds: [row.id], cancelRemote: true }).then(() =>
        hydrateFromBackend(),
      );
    },
    [hydrateFromBackend],
  );

  const handleReturnToInbox = useCallback(
    (row: InvoiceRow) => {
      void returnInvoicesToInbox([row.id]).then((res) => {
        setInboxCount(res.inboxInvoices.length);
        return hydrateFromBackend();
      });
    },
    [hydrateFromBackend, setInboxCount],
  );

  return (
    <Card padding={0} height="100%" elevation="low">
      <VStack height="100%" style={{ overflow: "hidden" }}>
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

        <VStack gap={2} paddingInline={3} paddingBlock={2}>
          <SourcesActionBar />
          <SegmentedControl
            label="票据筛选"
            size="sm"
            layout="fill"
            value={filter}
            onChange={(val) => setFilter(val as LedgerFilter)}
          >
            <SegmentedControlItem value="all" label="全部" />
            <SegmentedControlItem
              value="pending"
              label={pendingCount > 0 ? `待核验 ${pendingCount}` : "待核验"}
            />
            <SegmentedControlItem
              value="duplicate"
              label={duplicateCount > 0 ? `疑似重复 ${duplicateCount}` : "疑似重复"}
            />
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
          <AnimatePresence initial={false}>
            {visible.map((row) => (
              <motion.div
                key={row.id}
                layout={!reduced}
                initial={reduced ? false : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduced ? { opacity: 0 } : { opacity: 0, height: 0, overflow: "hidden" }}
                transition={{ duration: reduced ? 0 : 0.18, ease: [0.22, 1, 0.36, 1] }}
              >
                <SourceInvoiceRow
                  row={row}
                  onSelect={selectInvoice}
                  onMention={requestMentionInvoice}
                  onPreviewOriginal={handlePreviewOriginal}
                  onOpenSheet={openInvoiceSheet}
                  onChangeStatus={handleChangeStatus}
                  onChangeRole={handleChangeRole}
                  onReopenSubmitted={handleReopenSubmitted}
                  onReturnToInbox={handleReturnToInbox}
                />
              </motion.div>
            ))}
          </AnimatePresence>
          <ExcludedInvoicesDrawer
            items={excludedInvoices}
            onSelect={selectInvoice}
            onRestore={handleRestore}
          />
        </VStack>

        <Divider />

        <VStack gap={1} paddingInline={4} paddingBlock={3}>
          <HStack hAlign="between" vAlign="center">
            <Text type="label" weight="medium">
              当前可报销总额
            </Text>
            <Text type="large" weight="semibold" hasTabularNumbers>
              <CountUp value={reimbursableCents / 100} decimals={2} prefix="¥" />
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
      </VStack>
    </Card>
  );
}
