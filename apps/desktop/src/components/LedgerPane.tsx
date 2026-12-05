import { type LedgerFilter, useWorkbenchStore } from "../lib/useWorkbenchStore";
import type { InvoiceCategory, InvoiceRow, InvoiceStatus } from "../types/agui";

const FILTERS: { key: LedgerFilter; label: string }[] = [
  { key: "all", label: "全部" },
  { key: "pending", label: "待处理" },
  { key: "duplicate", label: "撞库" },
  { key: "confirmed", label: "已确认" },
];

const CATEGORY_LABEL: Record<InvoiceCategory, string> = {
  daily: "日常报销",
  travel: "差旅报销",
  entertainment: "招待费",
  needs_review: "待分类",
};

const STATUS_BADGE: Record<InvoiceStatus, { label: string; cls: string }> = {
  pending: { label: "待审", cls: "bg-slate-100 text-slate-700" },
  duplicate_suspected: { label: "疑似重复", cls: "bg-amber-100 text-amber-800" },
  skipped_duplicate: { label: "已跳过", cls: "bg-slate-100 text-slate-400 line-through" },
  needs_input: { label: "待补全", cls: "bg-indigo-100 text-indigo-800" },
  confirmed: { label: "已确认", cls: "bg-emerald-100 text-emerald-800" },
  submitted: { label: "已提单", cls: "bg-blue-100 text-blue-800" },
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

export function LedgerPane() {
  const { invoices, filter, setFilter, selectedInvoiceId, selectInvoice } = useWorkbenchStore();
  const visible = invoices.filter((r) => matchesFilter(r, filter));

  return (
    <section className="no-print flex h-full flex-col border-r border-slate-200 bg-slate-50/50">
      <div className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3">
        <span className="text-sm font-semibold text-slate-800">发票台账与对账</span>
        <div className="flex gap-1">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                filter === f.key ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 space-y-2 overflow-y-auto p-3">
        {visible.length === 0 && (
          <div className="rounded-xl border border-dashed border-slate-200 bg-white/70 p-6 text-center text-xs text-slate-500">
            暂无符合条件的发票记录。可在左侧输入指令，从飞书邮箱或本地目录拉取并整理发票。
          </div>
        )}
        {visible.map((row) => {
          const badge = STATUS_BADGE[row.status];
          const selected = row.id === selectedInvoiceId;
          return (
            <button
              key={row.id}
              type="button"
              onClick={() => selectInvoice(row.id)}
              className={`w-full rounded-xl border p-3 text-left transition ${
                selected
                  ? "border-indigo-400 bg-white shadow-xs"
                  : "border-slate-200 bg-white/80 hover:border-slate-300"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900">{row.vendor}</span>
                <span className="font-mono text-sm font-semibold text-slate-900">
                  ¥{row.amountYuan}
                </span>
              </div>
              <p className="mt-1 truncate text-xs text-slate-600">{row.description}</p>
              <div className="mt-2 flex items-center justify-between text-[11px]">
                <span className="text-slate-500">
                  {row.serviceDate} · {CATEGORY_LABEL[row.category]}
                  {row.projectName ? ` (${row.projectName})` : ""}
                </span>
                <span className={`rounded-full px-2 py-0.5 font-medium ${badge.cls}`}>
                  {badge.label}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      <div className="flex items-center justify-between border-t border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-600">
        <span>共 {invoices.length} 张候选票</span>
        <span className="font-medium text-slate-800">
          已确认/已提单{" "}
          {invoices.filter((r) => r.status === "confirmed" || r.status === "submitted").length} 张
        </span>
      </div>
    </section>
  );
}
