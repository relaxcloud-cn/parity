import { CheckCircle2, Download, Eye, FolderOpen, RotateCcw, Search } from "lucide-react";
import { Fragment, useMemo, useState } from "react";
import { formatMonthHeading, getRecordMonthKey } from "../../lib/ledgerStatsApi";
import { useWorkbenchStore } from "../../lib/useWorkbenchStore";
import type { InvoiceCategory, ReimbursedRecord } from "../../types/agui";
import type { LedgerDateBasis } from "../../types/ledgerStats";
import { fmtCents, parseCents } from "../sheets/sheetFormat";

const CATEGORY_LABEL: Record<InvoiceCategory, string> = {
  daily: "日常费用",
  travel: "差旅费用",
  entertainment: "业务招待",
  needs_review: "待归类",
};

interface Props {
  records: ReimbursedRecord[];
  dateBasis: LedgerDateBasis;
  periodLabel?: string | undefined;
  localSubmittedIds: Set<string>;
  settledBatchMap?: Record<string, string>;
  onRevertToConfirmed: (id: string) => Promise<void>;
  onOpenBatch: (batchId: string) => Promise<void>;
}

function escapeCsvCell(val: string): string {
  return /[",\n]/.test(val) ? `"${val.replace(/"/g, '""')}"` : val;
}

function formatSettlementLabel(status: string, settledAt?: string): string {
  if (status === "PENDING") return "审批中";
  return settledAt ? "已结清" : "待到账";
}

function exportLedgerCsv(rows: ReimbursedRecord[], settledBatchMap: Record<string, string>) {
  const header = [
    "业务日期",
    "提交日期",
    "销方/标题",
    "分类",
    "归属项目",
    "发票号码",
    "摘要说明",
    "所属批次",
    "来源",
    "结算状态",
    "到账日期",
    "金额(元)",
  ];
  const lines = rows.map((r) => {
    const settledAt = r.batchId ? settledBatchMap[r.batchId] : undefined;
    return [
      r.serviceDate ?? "",
      r.submittedAt,
      r.title,
      r.category ? CATEGORY_LABEL[r.category] : "",
      r.projectName ?? "",
      r.invoiceNumber ?? "",
      r.summary,
      r.batchTitle ?? "",
      r.source === "feishu" ? "企业审批" : "本地台账",
      formatSettlementLabel(r.status, settledAt),
      settledAt ?? "",
      r.amountYuan,
    ]
      .map(escapeCsvCell)
      .join(",");
  });
  const csv = `\uFEFF${[header.join(","), ...lines].join("\n")}`;
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `报销历史台账_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function matchesQuery(r: ReimbursedRecord, q: string): boolean {
  if (!q) return true;
  const hay = [r.title, r.summary, r.invoiceNumber, r.projectName, r.batchTitle]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return hay.includes(q);
}

function matchesSource(r: ReimbursedRecord, sourceFilter: "all" | "feishu" | "manual"): boolean {
  if (sourceFilter === "all") return true;
  return sourceFilter === "feishu" ? r.source === "feishu" : r.source !== "feishu";
}

function LedgerTableRow({
  row,
  settledAt,
  canRevert,
  onRevert,
  onOpenBatch,
  onPreviewOriginal,
}: {
  row: ReimbursedRecord;
  settledAt?: string | undefined;
  canRevert: boolean;
  onRevert: () => void;
  onOpenBatch: (batchId: string) => void;
  onPreviewOriginal: (invoiceId: string) => void;
}) {
  const isPending = row.status === "PENDING";
  const statusPill = isPending
    ? { label: "审批中", cls: "bg-[#ff9500]/12 text-[#b25000]", title: "审批流程进行中" }
    : settledAt
      ? {
          label: "已结清",
          cls: "bg-[#34c759]/15 text-[#1d7a36]",
          title: `已于 ${settledAt} 确认款项到账`,
        }
      : {
          label: "待到账",
          cls: "bg-[#0071e3]/10 text-[#0071e3]",
          title: "已提交报销，待财务款项到账核销",
        };
  return (
    <tr className="hover:bg-[#f5f5f7]/50">
      <td className="apple-num whitespace-nowrap px-3.5 py-3">
        <div className="font-medium text-[#1d1d1f]">{row.serviceDate ?? row.submittedAt}</div>
        {row.serviceDate && (
          <div className="text-[10.5px] text-[#86868b]">提交 {row.submittedAt}</div>
        )}
      </td>
      <td className="max-w-[280px] px-3.5 py-3">
        <div className="truncate font-medium text-[#1d1d1f]">{row.title}</div>
        <div className="mt-0.5 truncate text-[11px] text-[#86868b]">
          {row.summary}
          {row.projectName ? ` · ${row.projectName}` : ""}
        </div>
      </td>
      <td className="px-3.5 py-3">
        {row.category ? (
          <span className="rounded-full bg-black/[0.05] px-2 py-0.5 text-[10.5px] font-medium text-[#424245]">
            {CATEGORY_LABEL[row.category]}
          </span>
        ) : (
          <span className="text-[11px] text-[#aeaeb2]">—</span>
        )}
        {row.invoiceNumber && (
          <div className="apple-num mt-1 text-[10.5px] text-[#86868b]">{row.invoiceNumber}</div>
        )}
      </td>
      <td className="px-3.5 py-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="rounded-full bg-black/[0.05] px-2 py-0.5 text-[10.5px] text-[#6e6e73]">
            {row.source === "feishu" ? "企业审批" : "本地台账"}
          </span>
          {row.batchId && row.batchTitle && (
            <button
              type="button"
              onClick={() => onOpenBatch(row.batchId ?? "")}
              className="apple-ease inline-flex items-center gap-1 rounded-full bg-[#0071e3]/[0.08] px-2 py-0.5 text-[10.5px] font-medium text-[#0071e3] hover:bg-[#0071e3]/15"
            >
              <FolderOpen className="h-2.5 w-2.5" />
              {row.batchTitle}
            </button>
          )}
        </div>
      </td>
      <td className="apple-num whitespace-nowrap px-3.5 py-3 text-right text-[13px] font-semibold text-[#1d1d1f]">
        ¥{row.amountYuan}
      </td>
      <td className="whitespace-nowrap px-3.5 py-3 text-right">
        <div className="inline-flex items-center gap-1.5">
          <span
            title={statusPill.title}
            className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium ${statusPill.cls}`}
          >
            {statusPill.label}
          </span>
          {row.fileUrl && (
            <button
              type="button"
              onClick={() => onPreviewOriginal(row.id)}
              className="apple-ease inline-flex items-center gap-0.5 rounded-full border border-black/[0.08] bg-white px-2 py-0.5 text-[10.5px] font-medium text-[#0071e3] hover:bg-[#0071e3]/[0.07]"
            >
              <Eye className="h-2.5 w-2.5" />
              原件
            </button>
          )}
          {canRevert && (
            <button
              type="button"
              onClick={onRevert}
              className="apple-ease inline-flex items-center gap-0.5 rounded-full border border-black/[0.08] bg-[#f5f5f7] px-2 py-0.5 text-[10.5px] font-medium text-[#6e6e73] hover:bg-black/[0.07] hover:text-[#1d1d1f]"
            >
              <RotateCcw className="h-2.5 w-2.5" />
              移回
            </button>
          )}
        </div>
      </td>
    </tr>
  );
}

export function ReimbursedLedgerTable({
  records,
  dateBasis,
  periodLabel,
  localSubmittedIds,
  settledBatchMap = {},
  onRevertToConfirmed,
  onOpenBatch,
}: Props) {
  const { openOriginalPreview } = useWorkbenchStore();
  const [query, setQuery] = useState("");
  const [catFilter, setCatFilter] = useState<"all" | InvoiceCategory>("all");
  const [sourceFilter, setSourceFilter] = useState<"all" | "feishu" | "manual">("all");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return records.filter(
      (r) =>
        (catFilter === "all" || r.category === catFilter) &&
        matchesSource(r, sourceFilter) &&
        matchesQuery(r, q),
    );
  }, [records, query, catFilter, sourceFilter]);

  const groupedByMonth = useMemo(() => {
    const map = new Map<string, { rows: ReimbursedRecord[]; totalCents: number }>();
    for (const r of filtered) {
      const monthKey = getRecordMonthKey(r, dateBasis);
      const bucket = map.get(monthKey) ?? { rows: [], totalCents: 0 };
      bucket.rows.push(r);
      bucket.totalCents += parseCents(r.amountYuan);
      map.set(monthKey, bucket);
    }
    return Array.from(map.entries()).sort((a, b) => b[0].localeCompare(a[0]));
  }, [filtered, dateBasis]);

  const filteredCents = useMemo(
    () => filtered.reduce((s, r) => s + parseCents(r.amountYuan), 0),
    [filtered],
  );

  if (records.length === 0) {
    return (
      <div className="mx-auto my-8 max-w-md rounded-2xl border border-dashed border-black/[0.08] bg-[#f5f5f7]/60 p-8 text-center text-[12.5px] text-[#6e6e73]">
        <CheckCircle2 className="mx-auto h-6 w-6 text-[#aeaeb2]" />
        <p className="mt-2.5 font-semibold text-[#1d1d1f]">历史已报销台账（跨批次共享）</p>
        <p className="mt-1 text-[12px] leading-relaxed text-[#86868b]">
          仅汇总所有批次已提交审批、手动标记已报销或从企业审批同步的历史记录，用于跨批次与跨期补开发票的防重核验。
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#86868b]" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索销方、票号、项目或批次…"
              className="w-60 rounded-full border border-black/[0.09] bg-[#f5f5f7]/70 py-1.5 pr-3 pl-8 text-[12px] text-[#1d1d1f] outline-none focus:border-[#0071e3]/50 focus:bg-white"
            />
          </div>

          <div className="flex rounded-full bg-black/[0.05] p-0.5 text-[11px]">
            {(
              [
                { key: "all", label: "全部分类" },
                { key: "daily", label: "日常" },
                { key: "travel", label: "差旅" },
                { key: "entertainment", label: "招待" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setCatFilter(opt.key)}
                className={`apple-ease rounded-full px-2.5 py-1 font-medium ${
                  catFilter === opt.key
                    ? "bg-white text-[#1d1d1f] shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
                    : "text-[#6e6e73]"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value as "all" | "feishu" | "manual")}
            className="rounded-full border border-black/[0.09] bg-white px-3 py-1.5 text-[11.5px] text-[#424245] outline-none"
          >
            <option value="all">全部来源</option>
            <option value="feishu">企业审批</option>
            <option value="manual">本地台账</option>
          </select>
        </div>

        <button
          type="button"
          disabled={filtered.length === 0}
          onClick={() => exportLedgerCsv(filtered, settledBatchMap)}
          className="apple-ease inline-flex items-center gap-1.5 rounded-full border border-black/[0.09] bg-white px-3.5 py-1.5 text-[11.5px] font-medium text-[#1d1d1f] hover:bg-[#f5f5f7] disabled:opacity-40"
        >
          <Download className="h-3.5 w-3.5 text-[#1d7a36]" />
          导出对账单
        </button>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-black/[0.06] bg-white">
        <table className="w-full border-collapse text-left text-[12px]">
          <thead>
            <tr className="border-b border-black/[0.06] bg-[#fbfbfd] text-[11px] font-medium text-[#86868b]">
              <th className="px-3.5 py-2.5">业务 / 提交日期</th>
              <th className="px-3.5 py-2.5">销方与明细</th>
              <th className="px-3.5 py-2.5">分类与票号</th>
              <th className="px-3.5 py-2.5">所属批次 / 来源</th>
              <th className="px-3.5 py-2.5 text-right">金额</th>
              <th className="px-3.5 py-2.5 text-right">状态与操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-black/[0.05]">
            {groupedByMonth.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-[12px] text-[#86868b]">
                  {periodLabel ? `「${periodLabel}」暂无匹配的台账记录` : "没有匹配的台账记录"}
                  ，请调整账期、搜索关键词或筛选条件。
                </td>
              </tr>
            ) : (
              groupedByMonth.map(([monthKey, group]) => (
                <Fragment key={monthKey}>
                  <tr className="bg-[#f5f5f7]/80">
                    <td
                      colSpan={4}
                      className="px-3.5 py-2 text-[11.5px] font-semibold text-[#1d1d1f]"
                    >
                      <span>{formatMonthHeading(monthKey)}</span>
                      <span className="apple-num ml-2 font-normal text-[#86868b]">
                        共 {group.rows.length} 笔
                      </span>
                    </td>
                    <td className="apple-num px-3.5 py-2 text-right text-[12px] font-semibold text-[#1d1d1f]">
                      ¥{fmtCents(group.totalCents)}
                    </td>
                    <td className="px-3.5 py-2 text-right text-[10.5px] text-[#86868b]">
                      月度小计
                    </td>
                  </tr>
                  {group.rows.map((row) => (
                    <LedgerTableRow
                      key={row.id}
                      row={row}
                      settledAt={row.batchId ? settledBatchMap[row.batchId] : undefined}
                      canRevert={localSubmittedIds.has(row.id)}
                      onRevert={() => void onRevertToConfirmed(row.id)}
                      onOpenBatch={(bid) => void onOpenBatch(bid)}
                      onPreviewOriginal={openOriginalPreview}
                    />
                  ))}
                </Fragment>
              ))
            )}
          </tbody>
          {filtered.length > 0 && (
            <tfoot>
              <tr className="border-t border-black/[0.06] bg-[#fbfbfd] text-[11.5px] font-medium text-[#6e6e73]">
                <td colSpan={4} className="px-3.5 py-2.5">
                  当前筛选共 {filtered.length} 条记录
                </td>
                <td className="apple-num px-3.5 py-2.5 text-right text-[13px] font-semibold text-[#1d1d1f]">
                  ¥{fmtCents(filteredCents)}
                </td>
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
