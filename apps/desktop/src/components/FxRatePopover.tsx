import { Check, Copy, Globe, Loader2, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { type FxApiResp, requestFxConvert } from "../lib/fxApi";

const QUICK_CURRENCIES = [
  { code: "USD", label: "美元" },
  { code: "EUR", label: "欧元" },
  { code: "HKD", label: "港币" },
  { code: "JPY", label: "日元" },
  { code: "GBP", label: "英镑" },
  { code: "SGD", label: "新币" },
];

const ALL_CURRENCIES = [
  ...QUICK_CURRENCIES,
  { code: "AUD", label: "澳元" },
  { code: "CAD", label: "加元" },
  { code: "KRW", label: "韩元" },
  { code: "TWD", label: "台币" },
];

export function FxRatePopover() {
  const [open, setOpen] = useState(false);
  const [currency, setCurrency] = useState("USD");
  const [amount, setAmount] = useState("100");
  const [result, setResult] = useState<FxApiResp | null>(null);
  const [quotes, setQuotes] = useState<Record<string, FxApiResp>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const loadedQuotesRef = useRef(false);

  const runConvert = useCallback(async (cur: string, amt: string, forceRefresh = false) => {
    const cleaned = amt.trim();
    if (!cleaned) return;
    setLoading(true);
    setError(null);
    try {
      const res = await requestFxConvert({ currency: cur, amount: cleaned, forceRefresh });
      setResult(res);
      setQuotes((prev) => ({ ...prev, [cur]: res }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "汇率获取失败");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadQuickQuotes = useCallback(async (forceRefresh = false) => {
    const entries = await Promise.allSettled(
      QUICK_CURRENCIES.map(async ({ code }) => {
        const res = await requestFxConvert({ currency: code, amount: "100", forceRefresh });
        return [code, res] as const;
      }),
    );
    const next: Record<string, FxApiResp> = {};
    for (const item of entries) {
      if (item.status === "fulfilled") {
        next[item.value[0]] = item.value[1];
      }
    }
    if (Object.keys(next).length > 0) {
      setQuotes((prev) => ({ ...prev, ...next }));
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      void runConvert(currency, amount);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [open, currency, amount, runConvert]);

  useEffect(() => {
    if (!open || loadedQuotesRef.current) return;
    loadedQuotesRef.current = true;
    void loadQuickQuotes(false);
  }, [open, loadQuickQuotes]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const copyAudit = async () => {
    const text = result?.auditNote ?? (result ? `¥${result.cnyYuan}` : "");
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title="实时参考汇率与快速换算"
        className={`apple-ease inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-medium ${
          open
            ? "border-[#0071e3]/35 bg-[#f5f9ff] text-[#0071e3]"
            : "border-black/[0.07] bg-white/80 text-[#424245] hover:bg-white"
        }`}
      >
        <Globe className="h-3.5 w-3.5" />
        <span>汇率</span>
      </button>

      {open && (
        <div className="apple-enter absolute top-full right-0 z-30 mt-2 w-[328px] rounded-[20px] border border-black/[0.08] bg-white/95 p-4 shadow-[0_14px_36px_rgba(0,0,0,0.12)] backdrop-blur-xl">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-[13px] font-semibold text-[#1d1d1f]">实时参考汇率</h3>
              <p className="apple-num text-[10.5px] text-[#86868b]">
                {result ? `${result.source} · ${result.rateDate}` : "外币折合人民币（CNY）"}
              </p>
            </div>
            <button
              type="button"
              disabled={loading}
              onClick={() => {
                void runConvert(currency, amount, true);
                void loadQuickQuotes(true);
              }}
              className="inline-flex items-center gap-1 rounded-full bg-[#f5f5f7] px-2.5 py-1 text-[11px] font-medium text-[#424245] hover:bg-black/[0.08] disabled:opacity-45"
            >
              {loading ? (
                <Loader2 className="h-3 w-3 animate-spin text-[#0071e3]" />
              ) : (
                <RefreshCw className="h-3 w-3" />
              )}
              刷新
            </button>
          </div>

          <div className="mt-3 flex items-center gap-2 rounded-xl border border-black/[0.08] bg-[#f5f5f7]/70 p-2">
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              className="rounded-lg bg-white px-2 py-1.5 text-[12px] font-semibold text-[#1d1d1f] shadow-xs outline-none"
            >
              {ALL_CURRENCIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} {c.label}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="输入外币金额"
              className="apple-num min-w-0 flex-1 bg-transparent px-1 text-right text-[13.5px] font-semibold text-[#1d1d1f] outline-none"
            />
          </div>

          {error ? (
            <p className="mt-2 rounded-lg bg-[#fff5f5] px-2.5 py-1.5 text-[11px] text-[#b42318]">
              {error}
            </p>
          ) : (
            <div className="mt-2.5 flex items-center justify-between rounded-xl bg-[#f5f9ff] px-3 py-2.5">
              <div>
                <div className="apple-num text-[17px] font-semibold tracking-[-0.02em] text-[#0071e3]">
                  ¥{result?.cnyYuan ?? "—"}
                </div>
                {result && (
                  <div className="apple-num text-[10.5px] text-[#6e6e73]">
                    1 {result.currency} = {result.rate} CNY
                  </div>
                )}
              </div>
              {result && (
                <button
                  type="button"
                  onClick={() => void copyAudit()}
                  className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] font-medium text-[#424245] shadow-xs hover:text-[#1d1d1f]"
                >
                  {copied ? (
                    <Check className="h-3 w-3 text-[#34c759]" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  {copied ? "已复制" : "复制依据"}
                </button>
              )}
            </div>
          )}

          <div className="mt-3 grid grid-cols-3 gap-1.5">
            {QUICK_CURRENCIES.map((item) => {
              const q = quotes[item.code];
              const active = currency === item.code;
              return (
                <button
                  key={item.code}
                  type="button"
                  onClick={() => setCurrency(item.code)}
                  className={`apple-ease rounded-xl border px-2 py-1.5 text-left ${
                    active
                      ? "border-[#0071e3]/35 bg-[#f5f9ff]"
                      : "border-black/[0.06] bg-[#f5f5f7]/60 hover:bg-[#f5f5f7]"
                  }`}
                >
                  <div className="flex items-center justify-between text-[10.5px]">
                    <span className="font-semibold text-[#1d1d1f]">{item.code}</span>
                    <span className="text-[#86868b]">{item.label}</span>
                  </div>
                  <div className="apple-num mt-0.5 text-[11.5px] font-medium text-[#424245]">
                    {q ? q.rate : "…"}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
