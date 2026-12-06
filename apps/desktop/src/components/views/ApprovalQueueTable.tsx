import { Check, Clock } from "lucide-react";
import { useState } from "react";
import type { InvoiceCategory, InvoiceRow } from "../../types/agui";
import { fmtCents, parseCents } from "../sheets/sheetFormat";

const CATEGORY_LABEL: Record<InvoiceCategory, string> = {
  daily: "日常费用",
  travel: "差旅费用",
  entertainment: "业务招待",
  needs_review: "待归类",
};

interface Props {
  activeSessionTitle: string;
  rows: InvoiceRow[];
  onMarkSubmitted: (ids: string[]) => Promise<void>;
}

export function ApprovalQueueTable({ activeSessionTitle, rows, onMarkSubmitted }: Props) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const validSelected = selectedIds.filter((id) => rows.some((r) => r.id === id));
  const allChecked = rows.length > 0 && validSelected.length === rows.length;

  const toggleAll = () => {
    setSelectedIds(allChecked ? [] : rows.map((r) => r.id));
  };

  const toggleOne = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  if (rows.length === 0) {
    return (
      <div className="mx-auto my-8 max-w-md rounded-2xl border border-dashed border-black/[0.08] bg-[#f5f5f7]/60 p-8 text-center text-[12.5px] text-[#6e6e73]">
        <Clock className="mx-auto h-6 w-6 text-[#aeaeb2]" />
        <p className="mt-2.5 font-semibold text-[#1d1d1f]">
          「{activeSessionTitle}」暂无待提交的可报销单据
        </p>
        <p className="mt-1 text-[12px] text-[#86868b]">
          在当前批次的工作台完成合规核验与归类后，可报销票据将汇总至此队列。
        </p>
      </div>
    );
  }

  const byCat = (cat: InvoiceCategory) =>
    rows.filter((r) => r.category === cat).reduce((s, r) => s + parseCents(r.amountYuan), 0);
  const selectedCents = rows
    .filter((r) => validSelected.includes(r.id))
    .reduce((s, r) => s + parseCents(r.amountYuan), 0);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
        <div className="apple-num flex flex-wrap items-center gap-2 text-[#6e6e73]">
          <span className="rounded-full bg-[#f5f5f7] px-2.5 py-1">
            日常 ¥{fmtCents(byCat("daily"))}
          </span>
          <span className="rounded-full bg-[#f5f5f7] px-2.5 py-1">
            差旅 ¥{fmtCents(byCat("travel"))}
          </span>
          <span className="rounded-full bg-[#f5f5f7] px-2.5 py-1">
            招待 ¥{fmtCents(byCat("entertainment"))}
          </span>
        </div>

        {validSelected.length > 0 && (
          <button
            type="button"
            onClick={() => {
              void onMarkSubmitted(validSelected);
              setSelectedIds([]);
            }}
            className="apple-ease inline-flex items-center gap-1.5 rounded-full bg-[#1d7a36] px-3.5 py-1 text-[11.5px] font-medium text-white hover:bg-[#19692e] active:scale-[0.98]"
          >
            <Check className="h-3.5 w-3.5" />
            标记已选 {validSelected.length} 笔已报销（¥{fmtCents(selectedCents)}）
          </button>
        )}
      </div>

      <div className="overflow-x-auto rounded-2xl border border-black/[0.06] bg-white">
        <table className="w-full border-collapse text-left text-[12px]">
          <thead>
            <tr className="border-b border-black/[0.06] bg-[#fbfbfd] text-[11px] font-medium text-[#86868b]">
              <th className="w-10 px-3 py-2.5 text-center">
                <input
                  type="checkbox"
                  checked={allChecked}
                  onChange={toggleAll}
                  aria-label="全选待提交单据"
                  className="h-3.5 w-3.5 rounded accent-[#0071e3]"
                />
              </th>
              <th className="px-3 py-2.5">业务日期</th>
              <th className="px-3 py-2.5">销方与说明</th>
              <th className="px-3 py-2.5">分类 / 票号</th>
              <th className="px-3 py-2.5 text-right">金额</th>
              <th className="px-3 py-2.5 text-right">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-black/[0.05]">
            {rows.map((row) => (
              <tr key={row.id} className="hover:bg-[#f5f5f7]/50">
                <td className="px-3 py-3 text-center">
                  <input
                    type="checkbox"
                    checked={validSelected.includes(row.id)}
                    onChange={() => toggleOne(row.id)}
                    aria-label={`选择 ${row.vendor}`}
                    className="h-3.5 w-3.5 rounded accent-[#0071e3]"
                  />
                </td>
                <td className="apple-num whitespace-nowrap px-3 py-3 text-[#6e6e73]">
                  {row.serviceDate}
                </td>
                <td className="max-w-[300px] px-3 py-3">
                  <div className="truncate font-medium text-[#1d1d1f]">{row.vendor}</div>
                  <div className="mt-0.5 truncate text-[11px] text-[#86868b]">
                    {row.description}
                    {row.projectName ? ` · 项目：${row.projectName}` : ""}
                  </div>
                </td>
                <td className="px-3 py-3">
                  <span className="rounded-full bg-black/[0.05] px-2 py-0.5 text-[10.5px] font-medium text-[#424245]">
                    {CATEGORY_LABEL[row.category]}
                  </span>
                  {row.invoiceNumber && (
                    <div className="apple-num mt-1 text-[10.5px] text-[#86868b]">
                      {row.invoiceNumber}
                    </div>
                  )}
                </td>
                <td className="apple-num whitespace-nowrap px-3 py-3 text-right text-[13px] font-semibold text-[#1d1d1f]">
                  ¥{row.amountYuan}
                </td>
                <td className="whitespace-nowrap px-3 py-3 text-right">
                  <button
                    type="button"
                    onClick={() => void onMarkSubmitted([row.id])}
                    className="apple-ease inline-flex items-center gap-1 rounded-full border border-[#34c759]/35 bg-[#34c759]/10 px-3 py-1 text-[11px] font-medium text-[#1d7a36] hover:bg-[#34c759]/20"
                  >
                    <Check className="h-3 w-3" />
                    标记已报销
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
