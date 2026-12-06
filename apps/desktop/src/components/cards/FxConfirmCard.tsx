import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Check, Globe, Loader2, RefreshCw } from "lucide-react";
import { useState } from "react";
import { buildFxConfirmAction, requestFxConvert } from "../../lib/fxApi";
import { useWorkbenchStore } from "../../lib/useWorkbenchStore";
import type { AgUiCard, CardAction } from "../../types/agui";
import { CountUp } from "../ui/CountUp";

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

  const defaultFxMode = useWorkbenchStore((s) => s.config?.workflow?.defaultFxMode ?? "rate");
  const [mode, setMode] = useState<"rate" | "actual">(defaultFxMode);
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
    <Card padding={4} elevation="low">
      <VStack gap={3}>
        <HStack justify="between" align="start" gap={2}>
          <HStack align="start" gap={2}>
            <Globe className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
            <VStack gap={0.5}>
              <Text size="sm" weight="semibold">
                {card.title}
              </Text>
              <Text size="xsm" color="secondary" hasTabularNumbers>
                {vendor}
                {serviceDate ? ` · ${serviceDate}` : ""} · 原币 {currency} {foreignAmount}
              </Text>
            </VStack>
          </HStack>
          <span className="inline-flex shrink-0 items-center rounded-full bg-accent-muted px-2.5 py-0.5 text-xs font-semibold text-accent">
            <CountUp
              value={mode === "actual" ? actualYuan || "0.00" : cnyYuan}
              decimals={2}
              prefix="¥"
            />
          </span>
        </HStack>

        <SegmentedControl
          label="折算方式"
          value={mode}
          onChange={(v) => {
            setMode(v as "rate" | "actual");
            setError(null);
          }}
          size="sm"
          layout="fill"
        >
          <SegmentedControlItem value="rate" label="按参考汇率折算" />
          <SegmentedControlItem value="actual" label="按信用卡/支付宝实付" />
        </SegmentedControl>

        {mode === "rate" ? (
          <Card padding={3} variant="muted">
            <VStack gap={2}>
              <HStack justify="between" align="center" gap={2} wrap="wrap">
                <HStack align="center" gap={1.5}>
                  <Text size="xsm" color="secondary">
                    1 {currency} =
                  </Text>
                  <TextInput
                    label="汇率"
                    isLabelHidden
                    size="sm"
                    width={96}
                    value={rate}
                    onChange={setRate}
                    onEnter={() => {
                      if (rate.trim()) void recalculate({ overrideRate: rate.trim() });
                    }}
                  />
                  <Text size="xsm" color="secondary">
                    CNY
                  </Text>
                </HStack>
                <Button
                  variant="secondary"
                  size="sm"
                  label="刷新实时汇率"
                  isDisabled={busy}
                  icon={
                    busy ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <RefreshCw className="h-3 w-3" />
                    )
                  }
                  onClick={() => void recalculate({ forceRefresh: true })}
                />
              </HStack>
              <Text size="xsm" color="secondary" hasTabularNumbers>
                口径：{source} · 汇率日期 {rateDate || "实时"} · 精确四舍五入至分
              </Text>
            </VStack>
          </Card>
        ) : (
          <Card padding={3} variant="muted">
            <TextInput
              label="账单实付人民币（¥）"
              size="sm"
              value={actualYuan}
              onChange={setActualYuan}
              placeholder="如 361.20"
            />
          </Card>
        )}

        {error && (
          <div className="rounded-lg border border-error bg-error-muted px-2.5 py-1.5 text-error">
            <Text size="xsm" color="inherit">
              {error}
            </Text>
          </div>
        )}

        <HStack justify="end">
          <Button
            variant="primary"
            size="sm"
            label="确认折算并入账"
            isDisabled={busy || (mode === "rate" && cnyCents <= 0)}
            icon={<Check className="h-3.5 w-3.5" />}
            onClick={handleConfirm}
          />
        </HStack>
      </VStack>
    </Card>
  );
}
