import { useEffect, useState } from "react";
import { useWorkbenchStore } from "../../lib/useWorkbenchStore";
import type { AppConfigSummary, InvoiceRow } from "../../types/agui";
import { AutoGrowTextarea } from "./AutoGrowTextarea";
import { extractRouteDest, fmtCents, parseCents, toChineseCapital } from "./sheetFormat";

type TravelColumn = "flight" | "train" | "taxi" | "lodging";

function classifyTravelColumn(inv: InvoiceRow): TravelColumn {
  const text = `${inv.vendor} ${inv.description}`.toLowerCase();
  if (
    /滴滴|高德|曹操|t3|优步|uber|打车|网约车|市内交通|快车|专车|出租/.test(text) &&
    !/铁路|12306|高铁|动车/.test(text)
  ) {
    return "taxi";
  }
  if (/铁路|12306|铁道|高铁|动车|火车|车次/.test(text)) return "train";
  if (/航空|机票|航班|飞机|airlines|airways/.test(text)) return "flight";
  if (/酒店|宾馆|旅馆|住宿|房费|hotel|inn/.test(text)) return "lodging";
  return "taxi";
}

interface Props {
  invoices: InvoiceRow[];
  config: AppConfigSummary | null;
}

interface TravelRow {
  id: string;
  destination: string;
  dateRange: string;
  flight: string;
  train: string;
  taxi: string;
  lodging: string;
  allowance: string;
}

const INPUT =
  "w-full rounded-[3px] bg-transparent px-1 py-0.5 text-inherit outline-none focus:bg-[#3b5bdb]/[0.06]";
const TH = "border border-black bg-[#fafafa] px-2 py-1.5 text-center font-semibold";
const TD = "border border-black px-2 py-1.5 align-middle";

const EMPTY_ROW = (id: string): TravelRow => ({
  id,
  destination: "",
  dateRange: "",
  flight: "",
  train: "",
  taxi: "",
  lodging: "",
  allowance: "",
});

const FIELDS = [
  "destination",
  "dateRange",
  "flight",
  "train",
  "taxi",
  "lodging",
  "allowance",
] as const;

function fmtNonZero(cents: number): string {
  return cents > 0 ? fmtCents(cents) : "";
}

function buildTravelSummaryRow(invoices: InvoiceRow[]): TravelRow {
  const first = invoices[0];
  const sums = { flight: 0, train: 0, taxi: 0, lodging: 0 };
  for (const inv of invoices) {
    sums[classifyTravelColumn(inv)] += parseCents(inv.amountYuan);
  }
  return {
    ...EMPTY_ROW("t0"),
    destination: first ? extractRouteDest(first.description) : "",
    dateRange: first?.serviceDate ?? "",
    flight: fmtNonZero(sums.flight),
    train: fmtNonZero(sums.train),
    taxi: fmtNonZero(sums.taxi),
    lodging: fmtNonZero(sums.lodging),
  };
}

export function TravelExpenseSheet({ invoices, config }: Props) {
  const updateInvoice = useWorkbenchStore((s) => s.updateInvoice);
  const [name, setName] = useState(config?.profile.name ?? "");
  const [dept, setDept] = useState(config?.profile.department ?? "");
  const [title, setTitle] = useState(config?.profile.title ?? "");
  const [projectName, setProjectName] = useState("");
  const [reason, setReason] = useState("项目出差");
  const [attachments, setAttachments] = useState("0");
  const [rows, setRows] = useState<TravelRow[]>(() => [EMPTY_ROW("t0"), EMPTY_ROW("t1")]);

  useEffect(() => {
    if (config) {
      setName(config.profile.name);
      setDept(config.profile.department);
      setTitle(config.profile.title);
    }
  }, [config]);

  useEffect(() => {
    if (invoices.length === 0) return;
    setProjectName(invoices[0]?.projectName ?? "通用出差");
    setAttachments(String(invoices.reduce((s, i) => s + (i.hasItinerary ? 2 : 1), 0)));
    setRows([buildTravelSummaryRow(invoices), EMPTY_ROW("t1")]);
  }, [invoices]);

  const commitProjectName = () => {
    const trimmed = projectName.trim();
    if (!trimmed) return;
    for (const inv of invoices) {
      if ((inv.projectName ?? "").trim() !== trimmed) {
        void updateInvoice({ id: inv.id, projectName: trimmed });
      }
    }
  };

  const totalCents = rows.reduce(
    (s, r) =>
      s +
      parseCents(r.flight) +
      parseCents(r.train) +
      parseCents(r.taxi) +
      parseCents(r.lodging) +
      parseCents(r.allowance),
    0,
  );

  return (
    <div>
      <h2 className="mb-2.5 text-center text-[18px] font-bold tracking-[0.25em]">差旅费报销表</h2>
      <table className="w-full table-fixed border-collapse">
        <colgroup>
          <col style={{ width: "17%" }} />
          <col style={{ width: "21%" }} />
          <col style={{ width: "11%" }} />
          <col style={{ width: "11%" }} />
          <col style={{ width: "12%" }} />
          <col style={{ width: "14%" }} />
          <col style={{ width: "14%" }} />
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
            <td className={TH}>职务</td>
            <td colSpan={2} className={TD}>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className={`${INPUT} text-center`}
              />
            </td>
          </tr>
          <tr>
            <td className={TH}>项目名称</td>
            <td colSpan={6} className={TD}>
              <AutoGrowTextarea
                value={projectName}
                onChange={setProjectName}
                onBlur={commitProjectName}
              />
            </td>
          </tr>
          <tr>
            <td className={TH}>出差事由</td>
            <td colSpan={3} className={TD}>
              <AutoGrowTextarea value={reason} onChange={setReason} />
            </td>
            <td className={TH}>附单据</td>
            <td colSpan={2} className={TD}>
              <div className="flex items-center justify-center gap-1">
                <input
                  value={attachments}
                  onChange={(e) => setAttachments(e.target.value)}
                  className={`${INPUT} apple-num w-12 text-center`}
                />
                <span>张</span>
              </div>
            </td>
          </tr>
          <tr>
            <td rowSpan={2} className={TH}>
              出差地点
            </td>
            <td rowSpan={2} className={TH}>
              起止日期
            </td>
            <td colSpan={3} className={TH}>
              交通费
            </td>
            <td rowSpan={2} className={TH}>
              住宿费
            </td>
            <td rowSpan={2} className={TH}>
              补助
            </td>
          </tr>
          <tr>
            <td className={TH}>飞机</td>
            <td className={TH}>火车</td>
            <td className={TH}>市内交通</td>
          </tr>
          {rows.map((row) => (
            <tr key={row.id} className="h-8">
              {FIELDS.map((field) => (
                <td key={field} className={TD}>
                  <input
                    value={row[field]}
                    onChange={(e) =>
                      setRows((prev) =>
                        prev.map((r) => (r.id === row.id ? { ...r, [field]: e.target.value } : r)),
                      )
                    }
                    className={`${INPUT} ${
                      field === "destination"
                        ? "text-center"
                        : field === "dateRange"
                          ? "apple-num text-center"
                          : "apple-num text-right"
                    }`}
                  />
                </td>
              ))}
            </tr>
          ))}
          <tr>
            <td className={TH}>报销金额合计</td>
            <td colSpan={6} className={`${TD} apple-num font-semibold`}>
              ¥{fmtCents(totalCents)}（大写：{toChineseCapital(totalCents)}）
            </td>
          </tr>
          <tr className="h-9">
            <td className={TH}>部门负责人（签字）</td>
            <td colSpan={6} className={TD} />
          </tr>
          <tr className="h-9">
            <td className={TH}>总经理（签字）</td>
            <td colSpan={6} className={TD} />
          </tr>
        </tbody>
      </table>
    </div>
  );
}
