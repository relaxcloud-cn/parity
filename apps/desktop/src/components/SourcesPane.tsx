import { ReceiptText } from "lucide-react";
import { type LedgerFilter, useWorkbenchStore } from "../lib/useWorkbenchStore";
import type { InvoiceCategory, InvoiceRow, InvoiceStatus } from "../types/agui";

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
    return row.status === "duplicate_suspected" || row.status === "skipped_duplicate";
  }
  if (filter === "confirmed") {
    return row.status === "confirmed" || row.status === "submitted";
  }
  return row.status === "pending" || row.status === "needs_input";
}

export function SourcesPane() {
  const { invoices, filter, setFilter, selectedInvoiceId, selectInvoice } = useWorkbenchStore();
  const visible = invoices.filter((r) => matchesFilter(r, filter));
  const readyCount = invoices.filter(
    (r) => r.status === "confirmed" || r.status === "submitted",
  ).length;

  return (
    <section className="no-print apple-surface flex h-full flex-col overflow-hidden rounded-[20px]">
      <div className="flex items-center justify-between border-b border-black/[0.05] px-4 py-3.5">
        <span className="inline-flex items-center gap-2 text-[13px] font-semibold tracking-[-0.01em] text-[#1d1d1f]">
          <ReceiptText className="h-4 w-4 text-[#6e6e73]" />
          票据清单
        </span>
        <span className="apple-num rounded-full bg-black/[0.05] px-2.5 py-0.5 text-[11px] font-medium text-[#6e6e73]">
          共 {invoices.length} 份
        </span>
      </div>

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

      <div className="flex-1 space-y-1 overflow-y-auto p-2.5">
        {visible.length === 0 && (
          <div className="mt-6 rounded-2xl border border-dashed border-black/[0.08] bg-[#f5f5f7]/60 px-5 py-7 text-center text-[12px] leading-relaxed text-[#6e6e73]">
            当前筛选条件下暂无票据。点击上方「归集新票据」或在右侧发起核验。
          </div>
        )}
        {visible.map((row) => {
          const meta = STATUS_META[row.status];
          const selected = row.id === selectedInvoiceId;
          return (
            <button
              key={row.id}
              type="button"
              onClick={() => selectInvoice(row.id)}
              className={`apple-ease w-full rounded-[14px] border px-3 py-2.5 text-left ${
                selected
                  ? "border-[#0071e3]/30 bg-[#0071e3]/[0.06]"
                  : "border-transparent bg-transparent hover:bg-black/[0.03]"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-2">
                  <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${meta.dot}`} />
                  <span className="truncate text-[12.5px] font-medium text-[#1d1d1f]">
                    {row.vendor}
                  </span>
                </span>
                <span className="apple-num shrink-0 text-[13px] font-semibold text-[#1d1d1f]">
                  ¥{row.amountYuan}
                </span>
              </div>
              <p className="mt-1 truncate pl-3.5 text-[11.5px] text-[#6e6e73]">{row.description}</p>
              <div className="mt-1.5 flex items-center justify-between pl-3.5 text-[11px]">
                <span className="apple-num text-[#86868b]">
                  {row.serviceDate} · {CATEGORY_LABEL[row.category]}
                  {row.projectName ? ` · ${row.projectName}` : ""}
                </span>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${meta.badge}`}>
                  {meta.label}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      <div className="flex items-center justify-between border-t border-black/[0.05] bg-[#fbfbfd] px-4 py-2.5 text-[11.5px] text-[#6e6e73]">
        <span>可报销 / 已提交</span>
        <span className="apple-num font-semibold text-[#1d1d1f]">
          {readyCount} / {invoices.length} 份
        </span>
      </div>
    </section>
  );
}
