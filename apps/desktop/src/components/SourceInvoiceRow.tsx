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

const STATUS_META: Record<InvoiceStatus, { label: string; dot: string; badge: string }> = {
  pending: { label: "待核验", dot: "bg-[#8e8e93]", badge: "bg-black/[0.05] text-[#424245]" },
  duplicate_suspected: {
    label: "疑似重复",
    dot: "bg-[#d97706]",
    badge: "bg-[#d97706]/12 text-[#b45309]",
  },
  skipped_duplicate: {
    label: "已排除",
    dot: "bg-[#c7c7cc]",
    badge: "bg-black/[0.04] text-[#8e8e93] line-through",
  },
  needs_input: {
    label: "待补充信息",
    dot: "bg-[#3b5bdb]",
    badge: "bg-[#3b5bdb]/10 text-[#3b5bdb]",
  },
  confirmed: {
    label: "可报销",
    dot: "bg-[#16a34a]",
    badge: "bg-[#16a34a]/12 text-[#15803d]",
  },
  submitted: {
    label: "已提交审批",
    dot: "bg-[#4f46e5]",
    badge: "bg-[#4f46e5]/12 text-[#4338ca]",
  },
};

function rolePill(row: InvoiceRow): { label: string; cls: string } | null {
  if (row.role === "substitute") {
    return row.substituteLinked
      ? { label: "替票冲抵", cls: "bg-[#4f46e5]/12 text-[#4338ca]" }
      : { label: "替票", cls: "bg-[#4f46e5]/10 text-[#4f46e5]" };
  }
  if (row.role === "uninvoiced_expense") {
    return row.substituteLinked
      ? { label: "已配替票", cls: "bg-black/[0.06] text-[#6e6e73]" }
      : { label: "无票待替", cls: "bg-[#d97706]/15 text-[#9a4b00]" };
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
  const pill = rolePill(row);

  return (
    <div
      onContextMenu={(e) => onContextMenu(e, row)}
      className={`group rounded-[14px] border px-3 py-2.5 ${
        selected
          ? "border-[#0071e3]/30 bg-[#0071e3]/[0.06]"
          : "border-transparent bg-transparent hover:bg-black/[0.03]"
      }`}
    >
      <button type="button" onClick={() => onSelect(row.id)} className="w-full text-left">
        <div className="flex items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-1.5">
            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${meta.dot}`} />
            <span className="truncate text-[12.5px] font-medium text-[#1d1d1f]">{row.vendor}</span>
            {pill && (
              <span
                className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9.5px] font-medium ${pill.cls}`}
              >
                {pill.label}
              </span>
            )}
          </span>
          <span className="apple-num shrink-0 text-[13px] font-semibold text-[#1d1d1f]">
            ¥{row.amountYuan}
          </span>
        </div>
        <p className="mt-1 truncate pl-3.5 text-[11.5px] text-[#6e6e73]">{row.description}</p>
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
          onClick={() => onMention(row)}
          title="在中间对话中 @ 提及此票以修改描述或归类"
          className="inline-flex items-center gap-0.5 rounded-full border border-[#0071e3]/25 bg-[#0071e3]/[0.07] px-2 py-0.5 text-[10.5px] font-medium text-[#0055b3] hover:bg-[#0071e3]/15"
        >
          <AtSign className="h-2.5 w-2.5" />
          提及
        </button>
        <button
          type="button"
          onClick={() => onSelect(row.id)}
          className="inline-flex items-center gap-1 rounded-full border border-black/[0.08] bg-white px-2.5 py-0.5 text-[10.5px] font-medium text-[#1d1d1f] hover:border-[#0071e3]/40 hover:text-[#0071e3]"
        >
          <SlidersHorizontal className="h-2.5 w-2.5" />
          编辑归类
        </button>
        <button
          type="button"
          onClick={() => {
            onSelect(row.id);
            onOpenSheet(row.category);
          }}
          className="inline-flex items-center gap-1 rounded-full border border-black/[0.08] bg-white px-2.5 py-0.5 text-[10.5px] font-medium text-[#1d1d1f] hover:border-[#1d7a36]/40 hover:text-[#1d7a36]"
        >
          <FileSpreadsheet className="h-2.5 w-2.5" />
          贴票单
        </button>
        {canQuickConfirm && (
          <button
            type="button"
            onClick={() => onQuickConfirm(row.id)}
            className="inline-flex items-center gap-1 rounded-full bg-[#34c759]/12 px-2.5 py-0.5 text-[10.5px] font-medium text-[#1d7a36] hover:bg-[#34c759]/20"
          >
            <Check className="h-2.5 w-2.5" />
            确认报销
          </button>
        )}
      </div>
    </div>
  );
});
