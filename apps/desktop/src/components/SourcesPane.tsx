import { AtSign, Check, FileSpreadsheet, ReceiptText, SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { type LedgerFilter, useWorkbenchStore } from "../lib/useWorkbenchStore";
import type { InvoiceCategory, InvoiceRow, InvoiceStatus } from "../types/agui";
import { ExcludedInvoicesDrawer } from "./ExcludedInvoicesDrawer";
import { SourceContextMenu, type SourceContextMenuState } from "./SourceContextMenu";
import { SourcesActionBar } from "./SourcesActionBar";
import { fmtCents, parseCents } from "./sheets/sheetFormat";

const FILTERS: { key: LedgerFilter; label: string }[] = [
  { key: "all", label: "全部" },
  { key: "pending", label: "待核验" },
  { key: "duplicate", label: "疑似重复" },
  { key: "confirmed", label: "可报销" },
];

const CATEGORY_LABEL: Record<InvoiceCategory, string> = {
  daily: "日常费用",
  travel: "差旅费用",
  entertainment: "业务招待费",
  needs_review: "待归类",
};

const STATUS_META: Record<InvoiceStatus, { label: string; dot: string; badge: string }> = {
  pending: { label: "待核验", dot: "bg-[#8e8e93]", badge: "bg-black/[0.05] text-[#424245]" },
  duplicate_suspected: {
    label: "疑似重复",
    dot: "bg-[#ff9500]",
    badge: "bg-[#ff9500]/12 text-[#b25000]",
  },
  skipped_duplicate: {
    label: "已排除",
    dot: "bg-[#c7c7cc]",
    badge: "bg-black/[0.04] text-[#8e8e93] line-through",
  },
  needs_input: {
    label: "待补充信息",
    dot: "bg-[#0071e3]",
    badge: "bg-[#0071e3]/10 text-[#0071e3]",
  },
  confirmed: {
    label: "可报销",
    dot: "bg-[#34c759]",
    badge: "bg-[#34c759]/12 text-[#1d7a36]",
  },
  submitted: {
    label: "已提交审批",
    dot: "bg-[#5856d6]",
    badge: "bg-[#5856d6]/12 text-[#4240b3]",
  },
};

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

function rolePill(row: InvoiceRow): { label: string; cls: string } | null {
  if (row.role === "substitute") {
    return row.substituteLinked
      ? { label: "替票冲抵", cls: "bg-[#5856d6]/12 text-[#4240b3]" }
      : { label: "替票", cls: "bg-[#5856d6]/10 text-[#5856d6]" };
  }
  if (row.role === "uninvoiced_expense") {
    return row.substituteLinked
      ? { label: "已配替票", cls: "bg-black/[0.06] text-[#6e6e73]" }
      : { label: "无票待替", cls: "bg-[#ff9500]/15 text-[#9a4b00]" };
  }
  return null;
}

export function SourcesPane() {
  const {
    invoices,
    filter,
    setFilter,
    selectedInvoiceId,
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
      selectedInvoiceId: s.selectedInvoiceId,
      selectInvoice: s.selectInvoice,
      openInvoiceSheet: s.openInvoiceSheet,
      openOriginalPreview: s.openOriginalPreview,
      requestMentionInvoice: s.requestMentionInvoice,
      updateInvoice: s.updateInvoice,
    })),
  );
  const [ctxMenu, setCtxMenu] = useState<SourceContextMenuState | null>(null);
  const activeInvoices = invoices.filter((r) => r.status !== "skipped_duplicate");
  const excludedInvoices = invoices.filter((r) => r.status === "skipped_duplicate");
  const visible = activeInvoices.filter((r) => matchesFilter(r, filter));
  const billableInvoices = activeInvoices.filter((r) => r.role !== "uninvoiced_expense");
  const confirmedRows = billableInvoices.filter((r) => r.status === "confirmed");
  const submittedRows = billableInvoices.filter((r) => r.status === "submitted");
  const readyCount = confirmedRows.length + submittedRows.length;
  const confirmedCents = confirmedRows.reduce((s, r) => s + parseCents(r.amountYuan), 0);
  const submittedCents = submittedRows.reduce((s, r) => s + parseCents(r.amountYuan), 0);
  const reimbursableCents = confirmedCents + submittedCents;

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
          <div className="mt-6 rounded-2xl border border-dashed border-black/[0.08] bg-[#f5f5f7]/60 px-5 py-7 text-center text-[12px] leading-relaxed text-[#6e6e73]">
            {excludedInvoices.length > 0 && filter === "all"
              ? `当前无待报销票据（已自动收起 ${excludedInvoices.length} 份已排除重复票）`
              : "当前筛选条件下暂无票据。点击上方「导入本地票据」或「同步邮箱」开始核验。"}
          </div>
        )}
        {visible.map((row) => {
          const meta = STATUS_META[row.status];
          const selected = row.id === selectedInvoiceId;
          const canQuickConfirm = row.status !== "confirmed" && row.status !== "submitted";
          return (
            <div
              key={row.id}
              onContextMenu={(e) => {
                e.preventDefault();
                selectInvoice(row.id);
                setCtxMenu({ row, x: e.clientX, y: e.clientY });
              }}
              className={`group rounded-[14px] border px-3 py-2.5 ${
                selected
                  ? "border-[#0071e3]/30 bg-[#0071e3]/[0.06]"
                  : "border-transparent bg-transparent hover:bg-black/[0.03]"
              }`}
            >
              <button
                type="button"
                onClick={() => selectInvoice(row.id)}
                className="w-full text-left"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${meta.dot}`} />
                    <span className="truncate text-[12.5px] font-medium text-[#1d1d1f]">
                      {row.vendor}
                    </span>
                    {(() => {
                      const pill = rolePill(row);
                      return pill ? (
                        <span
                          className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9.5px] font-medium ${pill.cls}`}
                        >
                          {pill.label}
                        </span>
                      ) : null;
                    })()}
                  </span>
                  <span className="apple-num shrink-0 text-[13px] font-semibold text-[#1d1d1f]">
                    ¥{row.amountYuan}
                  </span>
                </div>
                <p className="mt-1 truncate pl-3.5 text-[11.5px] text-[#6e6e73]">
                  {row.description}
                </p>
                <div className="mt-1.5 flex items-center justify-between pl-3.5 text-[11px]">
                  <span className="apple-num truncate text-[#86868b]">
                    {row.serviceDate} · {CATEGORY_LABEL[row.category]}
                    {row.projectName ? ` · ${row.projectName}` : ""}
                  </span>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${meta.badge}`}
                  >
                    {meta.label}
                  </span>
                </div>
              </button>

              <div
                className={`mt-2 flex flex-wrap items-center gap-1.5 pl-3.5 ${
                  selected ? "opacity-100" : "opacity-0 group-hover:opacity-100"
                }`}
              >
                <button
                  type="button"
                  onClick={() => requestMentionInvoice(row)}
                  title="在中间对话中 @ 提及此票以修改描述或归类"
                  className="apple-ease inline-flex items-center gap-0.5 rounded-full border border-[#0071e3]/25 bg-[#0071e3]/[0.07] px-2 py-0.5 text-[10.5px] font-medium text-[#0055b3] hover:bg-[#0071e3]/15"
                >
                  <AtSign className="h-2.5 w-2.5" />
                  提及
                </button>
                <button
                  type="button"
                  onClick={() => selectInvoice(row.id)}
                  className="apple-ease inline-flex items-center gap-1 rounded-full border border-black/[0.08] bg-white px-2.5 py-0.5 text-[10.5px] font-medium text-[#1d1d1f] hover:border-[#0071e3]/40 hover:text-[#0071e3]"
                >
                  <SlidersHorizontal className="h-2.5 w-2.5" />
                  编辑归类
                </button>
                <button
                  type="button"
                  onClick={() => {
                    selectInvoice(row.id);
                    openInvoiceSheet(row.category);
                  }}
                  className="apple-ease inline-flex items-center gap-1 rounded-full border border-black/[0.08] bg-white px-2.5 py-0.5 text-[10.5px] font-medium text-[#1d1d1f] hover:border-[#1d7a36]/40 hover:text-[#1d7a36]"
                >
                  <FileSpreadsheet className="h-2.5 w-2.5" />
                  贴票单
                </button>
                {canQuickConfirm && (
                  <button
                    type="button"
                    onClick={() => {
                      selectInvoice(row.id);
                      void updateInvoice({ id: row.id, status: "confirmed" });
                    }}
                    className="apple-ease inline-flex items-center gap-1 rounded-full bg-[#34c759]/12 px-2.5 py-0.5 text-[10.5px] font-medium text-[#1d7a36] hover:bg-[#34c759]/20"
                  >
                    <Check className="h-2.5 w-2.5" />
                    确认报销
                  </button>
                )}
              </div>
            </div>
          );
        })}
        <ExcludedInvoicesDrawer
          items={excludedInvoices}
          selectedId={selectedInvoiceId}
          onSelect={selectInvoice}
          onRestore={(id) => {
            selectInvoice(id);
            void updateInvoice({ id, status: "confirmed" });
          }}
        />
      </div>

      <div className="space-y-1 border-t border-black/[0.05] bg-[#fbfbfd] px-4 py-2.5 text-[11.5px] text-[#6e6e73]">
        <div className="flex items-baseline justify-between">
          <span className="font-medium text-[#1d1d1f]">当前可报销总额</span>
          <span className="apple-num text-[15px] font-semibold tracking-[-0.01em] text-[#1d7a36]">
            ¥{fmtCents(reimbursableCents)}
          </span>
        </div>
        <div className="apple-num flex items-center justify-between text-[11px] text-[#86868b]">
          <span>
            待提交 ¥{fmtCents(confirmedCents)}
            {submittedCents > 0 ? ` · 已提交 ¥${fmtCents(submittedCents)}` : ""}
          </span>
          <span>
            {readyCount} / {billableInvoices.length} 份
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
