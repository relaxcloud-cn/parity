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

const FILTERS: { key: LedgerFilter; label: string }[] = [
  { key: "all", label: "全部" },
  { key: "pending", label: "待核验" },
  { key: "duplicate", label: "疑似重复" },
  { key: "confirmed", label: "可报销" },
];

function matchesFilter(row: InvoiceRow, filter: LedgerFilter): boolean {
  if (filter === "all") return true;
  if (filter === "duplicate") {
    return row.status === "duplicate_suspected";
  }
  if (filter === "confirmed") {
    return row.status === "confirmed" || row.status === "submitted";
  }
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
    <section
      style={{ contain: "layout style paint" }}
      className="no-print apple-surface flex h-full flex-col overflow-hidden rounded-[20px]"
    >
      <div className="flex items-center justify-between border-b border-black/[0.05] px-4 py-3.5">
        <span className="inline-flex items-center gap-2 text-[13px] font-semibold tracking-[-0.01em] text-[#1d1d1f]">
          <ReceiptText className="h-4 w-4 text-[#6e6e73]" />
          票据清单
        </span>
        <span className="apple-num rounded-full bg-black/[0.05] px-2.5 py-0.5 text-[11px] font-medium text-[#6e6e73]">
          共 {activeInvoices.length} 份
        </span>
      </div>

      <SourcesActionBar />

      <div className="border-b border-black/[0.05] px-3.5 py-2.5">
        <div className="grid grid-cols-4 rounded-[11px] bg-black/[0.05] p-0.5">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              className={`apple-ease rounded-[9px] py-1 text-[11px] font-medium ${
                filter === f.key
                  ? "bg-white text-[#1d1d1f] shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
                  : "text-[#6e6e73] hover:text-[#1d1d1f]"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 space-y-1.5 overflow-y-auto p-2.5">
        {visible.length === 0 && (
          <div className="mt-6 rounded-2xl border border-dashed border-black/[0.08] bg-[#f1f4f8]/60 px-5 py-7 text-center text-[12px] leading-relaxed text-[#6e6e73]">
            {excludedInvoices.length > 0 && filter === "all"
              ? `当前无待报销票据（已自动收起 ${excludedInvoices.length} 份已排除重复票）`
              : "当前筛选条件下暂无票据。点击上方「导入本地票据」或「同步邮箱」开始核验。"}
          </div>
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
      </div>

      <div className="space-y-1 border-t border-black/[0.05] bg-[#f8fafc] px-4 py-2.5 text-[11.5px] text-[#6e6e73]">
        <div className="flex items-baseline justify-between">
          <span className="font-medium text-[#1d1d1f]">当前可报销总额</span>
          <span className="apple-num text-[15px] font-semibold tracking-[-0.01em] text-[#15803d]">
            ¥{fmtCents(reimbursableCents)}
          </span>
        </div>
        <div className="apple-num flex items-center justify-between text-[11px] text-[#86868b]">
          <span>
            待提交 ¥{fmtCents(confirmedCents)}
            {submittedCents > 0 ? ` · 已提交 ¥${fmtCents(submittedCents)}` : ""}
          </span>
          <span>
            {readyCount} / {billableCount} 份
          </span>
        </div>
        <div className="text-[10px] text-[#a1a1a6]">右键票据可 @提及、预览原件或快捷切换状态</div>
      </div>

      <SourceContextMenu
        menu={ctxMenu}
        onClose={() => setCtxMenu(null)}
        onMention={(row) => requestMentionInvoice(row)}
        onEdit={(id) => selectInvoice(id)}
        onPreviewOriginal={(id) => openOriginalPreview(id)}
        onOpenSheet={(row) => {
          selectInvoice(row.id);
          openInvoiceSheet(row.category);
        }}
        onChangeStatus={(id, status) => {
          selectInvoice(id);
          void updateInvoice({ id, status });
        }}
        onChangeRole={(id, role) => {
          selectInvoice(id);
          void updateInvoice({ id, role });
        }}
      />
    </section>
  );
}
