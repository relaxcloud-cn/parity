import { useEffect, useState } from "react";
import type { AppConfigSummary, InvoiceRow } from "../../types/agui";
import { AutoGrowTextarea } from "./AutoGrowTextarea";
import { fmtCents, parseCents, toChineseCapital, todayIso } from "./sheetFormat";

interface Props {
  invoices: InvoiceRow[];
  config: AppConfigSummary | null;
}

const INPUT =
  "w-full rounded-[3px] bg-transparent px-1 py-0.5 text-inherit outline-none focus:bg-[#0071e3]/[0.06]";
const TH = "border border-black bg-[#fafafa] px-2 py-1.5 text-center font-semibold";
const TD = "border border-black px-2 py-1.5 align-middle";

export function EntertainmentExpenseSheet({ invoices, config }: Props) {
  const [name, setName] = useState(config?.profile.name ?? "");
  const [dept, setDept] = useState(config?.profile.department ?? "");
  const [title, setTitle] = useState(config?.profile.title ?? "");
  const [ent, setEnt] = useState({
    date: todayIso(),
    location: "",
    purpose: "",
    meal: "",
    entertainment: "",
    transport: "",
    lodging: "",
    gift: "",
    other: "",
  });

  useEffect(() => {
    if (config) {
      setName(config.profile.name);
      setDept(config.profile.department);
      setTitle(config.profile.title);
    }
  }, [config]);

  useEffect(() => {
    const first = invoices[0];
    if (!first) return;
    setEnt((prev) => ({
      ...prev,
      date: first.serviceDate || prev.date,
      location: first.vendor,
      purpose: first.description,
      meal: first.amountYuan,
    }));
  }, [invoices]);

  const totalCents =
    parseCents(ent.meal) +
    parseCents(ent.entertainment) +
    parseCents(ent.transport) +
    parseCents(ent.lodging) +
    parseCents(ent.gift) +
    parseCents(ent.other);

  const setField = (k: keyof typeof ent, v: string) => setEnt((p) => ({ ...p, [k]: v }));

  return (
    <div>
      <h2 className="mb-2.5 text-center text-[18px] font-bold tracking-[0.25em]">招待费申请表</h2>
      <table className="w-full table-fixed border-collapse">
        <colgroup>
          <col style={{ width: "18%" }} />
          <col style={{ width: "11%" }} />
          <col style={{ width: "16%" }} />
          <col style={{ width: "11%" }} />
          <col style={{ width: "16%" }} />
          <col style={{ width: "11%" }} />
          <col style={{ width: "17%" }} />
        </colgroup>
        <tbody>
          <tr>
            <td className={TH}>部门</td>
            <td colSpan={6} className={TD}>
              <input value={dept} onChange={(e) => setDept(e.target.value)} className={INPUT} />
            </td>
          </tr>
          <tr>
            <td className={TH}>姓名</td>
            <td colSpan={2} className={TD}>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                className={`${INPUT} text-center`}
              />
            </td>
            <td className={TH}>职务</td>
            <td colSpan={3} className={TD}>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className={`${INPUT} text-center`}
              />
            </td>
          </tr>
          <tr>
            <td className={TH}>报销时间</td>
            <td colSpan={2} className={TD}>
              <input
                value={ent.date}
                onChange={(e) => setField("date", e.target.value)}
                className={`${INPUT} apple-num text-center`}
              />
            </td>
            <td className={TH}>招待地址</td>
            <td colSpan={3} className={TD}>
              <AutoGrowTextarea value={ent.location} onChange={(v) => setField("location", v)} />
            </td>
          </tr>
          <tr>
            <td className={TH}>招待目的</td>
            <td colSpan={6} className={TD}>
              <AutoGrowTextarea value={ent.purpose} onChange={(v) => setField("purpose", v)} />
            </td>
          </tr>
          <tr>
            <td rowSpan={2} className={TH}>
              费用类别
            </td>
            <td className={TH}>餐费</td>
            <td className={TD}>
              <input
                value={ent.meal}
                onChange={(e) => setField("meal", e.target.value)}
                className={`${INPUT} apple-num text-right`}
              />
            </td>
            <td className={TH}>娱乐</td>
            <td className={TD}>
              <input
                value={ent.entertainment}
                onChange={(e) => setField("entertainment", e.target.value)}
                className={`${INPUT} apple-num text-right`}
              />
            </td>
            <td className={TH}>交通</td>
            <td className={TD}>
              <input
                value={ent.transport}
                onChange={(e) => setField("transport", e.target.value)}
                className={`${INPUT} apple-num text-right`}
              />
            </td>
          </tr>
          <tr>
            <td className={TH}>住宿费</td>
            <td className={TD}>
              <input
                value={ent.lodging}
                onChange={(e) => setField("lodging", e.target.value)}
                className={`${INPUT} apple-num text-right`}
              />
            </td>
            <td className={TH}>礼品</td>
            <td className={TD}>
              <input
                value={ent.gift}
                onChange={(e) => setField("gift", e.target.value)}
                className={`${INPUT} apple-num text-right`}
              />
            </td>
            <td className={TH}>其他</td>
            <td className={TD}>
              <input
                value={ent.other}
                onChange={(e) => setField("other", e.target.value)}
                className={`${INPUT} apple-num text-right`}
              />
            </td>
          </tr>
          <tr>
            <td className={TH}>招待金额合计</td>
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
