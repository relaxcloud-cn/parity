import { useEffect, useState } from "react";
import { resolveExpenseType } from "../../lib/expenseTypeUtils";
import { useWorkbenchStore } from "../../lib/useWorkbenchStore";
import type { AppConfigSummary, InvoiceRow } from "../../types/agui";
import { AutoGrowTextarea } from "./AutoGrowTextarea";
import { fmtCents, parseCents, toChineseCapital, todayIso } from "./sheetFormat";

export type DailySheetMode = "grouped" | "detailed";

interface Props {
  invoices: InvoiceRow[];
  config: AppConfigSummary | null;
  mode?: DailySheetMode;
}

interface DailyRow {
  id: string;
  invoiceId: string | null;
  purpose: string;
  amount: string;
}

const DAILY_ROW_COUNT = 5;
const INPUT =
  "w-full rounded-[3px] bg-transparent px-1 py-0.5 text-inherit outline-none focus:bg-[#3b5bdb]/[0.06]";
const TH = "border border-black bg-[#fafafa] px-2 py-1.5 text-center font-semibold";
const TD = "border border-black px-2 py-1.5 align-middle";

function buildGroupedRows(invoices: InvoiceRow[]): DailyRow[] {
  const buckets = new Map<string, number>();
  for (const inv of invoices) {
    const label = resolveExpenseType(inv);
    buckets.set(label, (buckets.get(label) ?? 0) + parseCents(inv.amountYuan));
  }
  const entries = Array.from(buckets.entries());
  const count = Math.max(DAILY_ROW_COUNT, entries.length);
  return Array.from({ length: count }, (_, idx) => {
    const pair = entries[idx];
    return {
      id: pair ? `grp-${idx}-${pair[0]}` : `d${idx}`,
      invoiceId: null,
      purpose: pair ? pair[0] : "",
      amount: pair ? `¥${fmtCents(pair[1])}` : "",
    };
  });
}

function buildDetailedRows(invoices: InvoiceRow[]): DailyRow[] {
  const count = Math.max(DAILY_ROW_COUNT, invoices.length);
  return Array.from({ length: count }, (_, idx) => ({
    id: invoices[idx]?.id ?? `d${idx}`,
    invoiceId: invoices[idx]?.id ?? null,
    purpose: invoices[idx]?.description ?? "",
    amount: invoices[idx] ? `¥${invoices[idx].amountYuan}` : "",
  }));
}

export function DailyExpenseSheet({ invoices, config, mode = "grouped" }: Props) {
  const updateInvoice = useWorkbenchStore((s) => s.updateInvoice);
  const [name, setName] = useState(config?.profile.name ?? "");
  const [dept, setDept] = useState(config?.profile.department ?? "");
  const [date, setDate] = useState(todayIso());
  const [rows, setRows] = useState<DailyRow[]>(() =>
    mode === "grouped" ? buildGroupedRows(invoices) : buildDetailedRows(invoices),
  );

  useEffect(() => {
    if (config) {
      setName(config.profile.name);
      setDept(config.profile.department);
    }
  }, [config]);

  useEffect(() => {
    setRows(mode === "grouped" ? buildGroupedRows(invoices) : buildDetailedRows(invoices));
  }, [invoices, mode]);

  const commitPurpose = (row: DailyRow) => {
    if (!row.invoiceId) return;
    const orig = invoices.find((i) => i.id === row.invoiceId);
    const trimmed = row.purpose.trim();
    if (orig && trimmed && trimmed !== orig.description.trim()) {
      void updateInvoice({ id: row.invoiceId, description: trimmed });
    }
  };

  const totalCents = rows.reduce((s, r) => s + parseCents(r.amount), 0);

  return (
    <div>
      <h2 className="mb-2.5 text-center text-[18px] font-bold tracking-[0.25em]">日常费用报销单</h2>
      <table className="w-full table-fixed border-collapse">
        <colgroup>
          <col style={{ width: "19%" }} />
          <col style={{ width: "15%" }} />
          <col style={{ width: "12%" }} />
          <col style={{ width: "20%" }} />
          <col style={{ width: "12%" }} />
          <col style={{ width: "22%" }} />
        </colgroup>
        <tbody>
          <tr>
            <td className={TH}>姓名</td>
            <td className={TD}>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                className={`${INPUT} text-center`}
              />
            </td>
            <td className={TH}>部门</td>
            <td className={TD}>
              <input
                value={dept}
                onChange={(e) => setDept(e.target.value)}
                className={`${INPUT} text-center`}
              />
            </td>
            <td className={TH}>日期</td>
            <td className={TD}>
              <input
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className={`${INPUT} apple-num text-center`}
              />
            </td>
          </tr>
          <tr>
            <td colSpan={4} className={TH}>
              摘要
            </td>
            <td colSpan={2} className={TH}>
              金额
            </td>
          </tr>
          {rows.map((row) => (
            <tr key={row.id} className="data-row h-8">
              <td colSpan={4} className={TD}>
                <AutoGrowTextarea
                  value={row.purpose}
                  onChange={(val) =>
                    setRows((prev) =>
                      prev.map((r) => (r.id === row.id ? { ...r, purpose: val } : r)),
                    )
                  }
                  onBlur={() => commitPurpose(row)}
                />
              </td>
              <td colSpan={2} className={TD}>
                <input
                  value={row.amount}
                  onChange={(e) =>
                    setRows((prev) =>
                      prev.map((r) => (r.id === row.id ? { ...r, amount: e.target.value } : r)),
                    )
                  }
                  className={`${INPUT} apple-num text-right`}
                />
              </td>
            </tr>
          ))}
          <tr>
            <td className={TH}>金额合计</td>
            <td colSpan={5} className={`${TD} apple-num font-semibold`}>
              ¥{fmtCents(totalCents)}（大写：{toChineseCapital(totalCents)}）
            </td>
          </tr>
          <tr className="h-9">
            <td className={TH}>财务负责人（签字）</td>
            <td colSpan={5} className={TD} />
          </tr>
        </tbody>
      </table>
      <p className="mt-1.5 text-[10.5px] text-[#333]">
        注：此表用于费用报销，交通费发票需提供行程单。
      </p>
    </div>
  );
}
