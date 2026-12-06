import { Check, CreditCard, Globe, Loader2, RefreshCw } from "lucide-react";
import { useState } from "react";
import { buildFxConfirmAction, requestFxConvert } from "../../lib/fxApi";
import type { AgUiCard, CardAction } from "../../types/agui";

interface Props {
  card: AgUiCard;
  onAction: (action: CardAction, label: string) => void;
}

function readStr(p: Record<string, unknown>, key: string, fallback: string): string {
  return typeof p[key] === "string" && p[key] ? (p[key] as string) : fallback;
}

export function FxConfirmCard({ card, onAction }: Props) {
  const p = card.payload;
  const vendor = readStr(p, "vendor", "海外商户");
  const serviceDate = readStr(p, "serviceDate", "");
  const currency = readStr(p, "currency", "USD");
  const foreignAmount = readStr(p, "foreignAmount", String(p.foreignAmount ?? "0.00"));

  const [mode, setMode] = useState<"rate" | "actual">("rate");
  const [rate, setRate] = useState(readStr(p, "rate", ""));
  const [rateDate, setRateDate] = useState(readStr(p, "rateDate", serviceDate));
  const [source, setSource] = useState(readStr(p, "source", "参考汇率"));
  const [cnyYuan, setCnyYuan] = useState(readStr(p, "cnyYuan", "0.00"));
  const [cnyCents, setCnyCents] = useState(typeof p.cnyCents === "number" ? p.cnyCents : 0);
  const [actualYuan, setActualYuan] = useState(readStr(p, "cnyYuan", ""));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const recalculate = async (opts: { forceRefresh?: boolean; overrideRate?: string }) => {
    setBusy(true);
    setError(null);
    try {
      const data = await requestFxConvert({
        currency,
        amount: foreignAmount,
        date: opts.forceRefresh ? undefined : serviceDate || undefined,
        overrideRate: opts.overrideRate,
        forceRefresh: Boolean(opts.forceRefresh),
      });
      setRate(data.rate);
      setRateDate(data.rateDate);
      setSource(data.source);
      setCnyYuan(data.cnyYuan);
      setCnyCents(data.cnyCents);
    } catch (err) {
      setError(err instanceof Error ? err.message : "汇率计算失败");
    } finally {
      setBusy(false);
    }
  };

  const handleConfirm = () => {
    const res = buildFxConfirmAction(card.card_id, {
      mode,
      currency,
      foreignAmount,
      rate,
      rateDate,
      source,
      cnyYuan,
      cnyCents,
      actualYuan,
    });
    if ("error" in res) {
      setError(res.error);
      return;
    }
    onAction(res.action, res.label);
  };

  return (
    <div className="rounded-[18px] border border-[#0071e3]/20 bg-white p-4 shadow-[0_2px_12px_rgba(0,0,0,0.04)]">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#0071e3]/10 text-[#0071e3]">
            <Globe className="h-4 w-4" />
          </span>
          <div>
            <h4 className="text-[13.5px] font-semibold text-[#1d1d1f]">{card.title}</h4>
            <p className="apple-num mt-0.5 text-[11.5px] text-[#6e6e73]">
              {vendor}
              {serviceDate ? ` · ${serviceDate}` : ""} · 原币 {currency} {foreignAmount}
            </p>
          </div>
        </div>
        <span className="apple-num rounded-full bg-[#0071e3]/10 px-2.5 py-0.5 text-[12px] font-semibold text-[#0071e3]">
          ¥{mode === "actual" ? actualYuan || "0.00" : cnyYuan}
        </span>
      </div>

      <div className="mt-3 flex rounded-xl bg-black/[0.04] p-0.5 text-[11.5px] font-medium">
        <button
          type="button"
          onClick={() => {
            setMode("rate");
            setError(null);
          }}
          className={`flex-1 rounded-[10px] py-1.5 ${mode === "rate" ? "bg-white text-[#1d1d1f] shadow-xs" : "text-[#6e6e73]"}`}
        >
          按参考汇率折算
        </button>
        <button
          type="button"
          onClick={() => {
            setMode("actual");
            setError(null);
          }}
          className={`inline-flex flex-1 items-center justify-center gap-1 rounded-[10px] py-1.5 ${mode === "actual" ? "bg-white text-[#1d1d1f] shadow-xs" : "text-[#6e6e73]"}`}
        >
          <CreditCard className="h-3 w-3" />
          按信用卡/支付宝实付
        </button>
      </div>

      {mode === "rate" ? (
        <div className="mt-3 space-y-2 rounded-xl bg-[#f5f5f7]/70 p-3 text-[12px]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2">
              <span className="text-[11.5px] text-[#6e6e73]">1 {currency} =</span>
              <input
                type="text"
                value={rate}
                onChange={(e) => setRate(e.target.value)}
                onBlur={() => {
                  if (rate.trim()) void recalculate({ overrideRate: rate.trim() });
                }}
                className="apple-num w-24 rounded-lg border border-black/[0.1] bg-white px-2 py-1 text-[12px] font-medium text-[#1d1d1f] outline-none focus:border-[#0071e3]"
              />
              <span className="text-[11.5px] text-[#6e6e73]">CNY</span>
            </label>
            <button
              type="button"
              disabled={busy}
              onClick={() => void recalculate({ forceRefresh: true })}
              className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] font-medium text-[#0071e3] shadow-xs hover:bg-[#f5f9ff] disabled:opacity-50"
            >
              {busy ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <RefreshCw className="h-3 w-3" />
              )}
              刷新实时汇率
            </button>
          </div>
          <p className="apple-num text-[11px] text-[#86868b]">
            口径：{source} · 汇率日期 {rateDate || "实时"} · 后端整型精确四舍五入到分
          </p>
        </div>
      ) : (
        <div className="mt-3 rounded-xl bg-[#f5f5f7]/70 p-3 text-[12px]">
          <label className="flex items-center gap-2">
            <span className="text-[11.5px] text-[#6e6e73]">账单实付人民币（¥）</span>
            <input
              type="text"
              value={actualYuan}
              onChange={(e) => setActualYuan(e.target.value)}
              placeholder="如 361.20"
              className="apple-num flex-1 rounded-lg border border-black/[0.1] bg-white px-2.5 py-1.5 text-[12.5px] font-semibold text-[#1d1d1f] outline-none focus:border-[#0071e3]"
            />
          </label>
        </div>
      )}

      {error && (
        <div className="mt-2 rounded-lg bg-[#fff5f5] px-2.5 py-1.5 text-[11px] text-[#b42318]">
          {error}
        </div>
      )}

      <div className="mt-3 flex justify-end">
        <button
          type="button"
          disabled={busy || (mode === "rate" && cnyCents <= 0)}
          onClick={handleConfirm}
          className="apple-ease inline-flex items-center gap-1.5 rounded-full bg-[#0071e3] px-4 py-1.5 text-[12px] font-medium text-white hover:bg-[#0077ed] active:scale-[0.98] disabled:opacity-45"
        >
          <Check className="h-3.5 w-3.5" />
          确认折算并入账
        </button>
      </div>
    </div>
  );
}
