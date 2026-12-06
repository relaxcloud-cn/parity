import type { CardAction } from "../types/agui";

export interface FxApiResp {
  currency?: string;
  rate: string;
  rateDate: string;
  source: string;
  cnyYuan: string;
  cnyCents: number;
  auditNote?: string;
  error?: string;
}

export function parseYuanToCents(raw: string): number | null {
  const cleaned = raw.trim().replace(/[¥￥,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [w, f = ""] = cleaned.split(".");
  return Number(w) * 100 + Number(f.padEnd(2, "0"));
}

export async function requestFxConvert(body: Record<string, unknown>): Promise<FxApiResp> {
  const res = await fetch("/api/fx/convert", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await res.json()) as FxApiResp;
  if (!res.ok) throw new Error(data.error ?? `汇率请求失败（${res.status}）`);
  return data;
}

export function buildFxConfirmAction(
  cardId: string,
  state: {
    mode: "rate" | "actual";
    currency: string;
    foreignAmount: string;
    rate: string;
    rateDate: string;
    source: string;
    cnyYuan: string;
    cnyCents: number;
    actualYuan: string;
  },
): { action: CardAction; label: string } | { error: string } {
  if (state.mode === "actual") {
    const cents = parseYuanToCents(state.actualYuan);
    if (cents === null || cents <= 0) {
      return { error: "请输入有效的实付人民币金额（如 361.20）" };
    }
    const yuan = (cents / 100).toFixed(2);
    return {
      action: {
        card_id: cardId,
        action: "confirm_fx",
        payload: {
          mode: "actual_billed",
          currency: state.currency,
          foreignAmount: state.foreignAmount,
          cnyYuan: yuan,
          cnyCents: cents,
          auditNote: `${state.currency} ${state.foreignAmount}，信用卡/实付 ¥${yuan}`,
        },
      },
      label: `实付入账 ¥${yuan}`,
    };
  }
  return {
    action: {
      card_id: cardId,
      action: "confirm_fx",
      payload: {
        mode: "fx_rate",
        currency: state.currency,
        foreignAmount: state.foreignAmount,
        rate: state.rate,
        rateDate: state.rateDate,
        source: state.source,
        cnyYuan: state.cnyYuan,
        cnyCents: state.cnyCents,
        auditNote: `${state.currency} ${state.foreignAmount} × ${state.rate}（${state.rateDate || "实时"}）= ¥${state.cnyYuan}`,
      },
    },
    label: `按汇率 ${state.rate} 折算 ¥${state.cnyYuan}`,
  };
}
