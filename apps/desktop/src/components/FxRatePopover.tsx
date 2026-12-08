import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Selector } from "@astryxdesign/core/Selector";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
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
      <Button
        variant={open ? "secondary" : "ghost"}
        size="sm"
        label="汇率"
        icon={<Globe className="h-3.5 w-3.5" />}
        onClick={() => setOpen((v) => !v)}
      />

      {open && (
        <div className="absolute top-full right-0 z-30 mt-2 w-[328px]">
          <Card padding={4} elevation="high">
            <VStack gap={3}>
              <HStack justify="between" align="center">
                <VStack gap={0.5}>
                  <Text size="sm" weight="semibold">
                    实时参考汇率
                  </Text>
                  <Text size="xsm" color="secondary">
                    {result ? `${result.source} · ${result.rateDate}` : "外币折合人民币（CNY）"}
                  </Text>
                </VStack>
                <Button
                  variant="secondary"
                  size="sm"
                  label="刷新"
                  isDisabled={loading}
                  icon={
                    loading ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <RefreshCw className="h-3 w-3" />
                    )
                  }
                  onClick={() => {
                    void runConvert(currency, amount, true);
                    void loadQuickQuotes(true);
                  }}
                />
              </HStack>

              <div className="flex items-center gap-2 rounded-xl border border-border bg-muted p-2">
                <Selector
                  label="币种"
                  isLabelHidden
                  size="sm"
                  variant="secondary"
                  placement="below"
                  value={currency}
                  options={ALL_CURRENCIES.map((c) => ({
                    value: c.code,
                    label: `${c.code} ${c.label}`,
                  }))}
                  onChange={setCurrency}
                />
                <input
                  type="text"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="输入外币金额"
                  className="min-w-0 flex-1 bg-transparent px-1 text-right text-sm font-semibold tabular-nums text-primary outline-none"
                />
              </div>

              {error ? (
                <Card padding={2} variant="red">
                  <Text size="xsm" color="inherit">
                    {error}
                  </Text>
                </Card>
              ) : (
                <Card padding={3} variant="blue">
                  <HStack justify="between" align="center">
                    <VStack gap={0.5}>
                      <span className="tabular-nums">
                        <Text size="lg" weight="semibold" color="accent">
                          ¥{result?.cnyYuan ?? "—"}
                        </Text>
                      </span>
                      {result && (
                        <span className="tabular-nums">
                          <Text size="xsm" color="secondary">
                            1 {result.currency} = {result.rate} CNY
                          </Text>
                        </span>
                      )}
                    </VStack>
                    {result && (
                      <Button
                        variant="secondary"
                        size="sm"
                        label={copied ? "已复制" : "复制依据"}
                        icon={
                          copied ? (
                            <Check className="h-3 w-3 text-success" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )
                        }
                        onClick={() => void copyAudit()}
                      />
                    )}
                  </HStack>
                </Card>
              )}

              <div className="grid grid-cols-3 gap-1.5">
                {QUICK_CURRENCIES.map((item) => {
                  const q = quotes[item.code];
                  const active = currency === item.code;
                  return (
                    <button
                      key={item.code}
                      type="button"
                      onClick={() => setCurrency(item.code)}
                      className="text-left"
                    >
                      <Card padding={2} variant={active ? "blue" : "muted"}>
                        <HStack justify="between" align="center">
                          <Text size="xsm" weight="semibold">
                            {item.code}
                          </Text>
                          <Text size="xsm" color="secondary">
                            {item.label}
                          </Text>
                        </HStack>
                        <div className="mt-0.5 tabular-nums">
                          <Text size="xsm" color="secondary">
                            {q ? q.rate : "…"}
                          </Text>
                        </div>
                      </Card>
                    </button>
                  );
                })}
              </div>
            </VStack>
          </Card>
        </div>
      )}
    </div>
  );
}
