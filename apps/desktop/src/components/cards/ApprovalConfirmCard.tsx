import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { ShieldCheck } from "lucide-react";
import { useMemo, useState } from "react";
import type { AgUiCard, CardAction } from "../../types/agui";
import { ApprovalPacketsDeck, parseApprovalPackets } from "../ApprovalPacketsDeck";
import { ClickSpark } from "../ui/ClickSpark";
import { CountUp } from "../ui/CountUp";

interface NormalizedApprovalItem {
  id: string;
  title: string;
  amountYuan: string;
}

interface Props {
  card: AgUiCard;
  onAction: (action: CardAction, label: string) => void;
}

function readStr(obj: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === "string" && val.trim().length > 0) return val.trim();
    if (typeof val === "number" && Number.isFinite(val)) return String(val);
  }
  return "";
}

function formatAmount(obj: Record<string, unknown>): string {
  const cents = obj.amountCents ?? obj.amount_cents;
  if (typeof cents === "number" && Number.isInteger(cents)) {
    const sign = cents < 0 ? "-" : "";
    const abs = Math.abs(cents);
    return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
  }
  const raw = readStr(obj, ["amountYuan", "amount_yuan", "amount"]);
  return raw ? raw.replace(/^[¥￥]/, "") : "0.00";
}

function normalizeItems(payload: Record<string, unknown>): NormalizedApprovalItem[] {
  const rawList = Array.isArray(payload.items)
    ? payload.items
    : Array.isArray(payload.invoices)
      ? payload.invoices
      : [];

  return rawList.map((entry, idx) => {
    if (!entry || typeof entry !== "object") {
      return { id: `item_${idx}`, title: String(entry ?? `票据 #${idx + 1}`), amountYuan: "0.00" };
    }
    const obj = entry as Record<string, unknown>;
    const id = readStr(obj, ["id", "invoiceId", "invoice_id"]) || `item_${idx}`;
    const directTitle = readStr(obj, ["title", "summary", "label", "name"]);
    const fallbackTitle = [
      readStr(obj, ["serviceDate", "service_date", "date"]),
      readStr(obj, ["vendor", "seller_name", "sellerName"]),
      readStr(obj, ["description"]),
    ]
      .filter(Boolean)
      .join(" · ");
    return {
      id,
      title: directTitle || fallbackTitle || `报销票据 #${idx + 1}`,
      amountYuan: formatAmount(obj),
    };
  });
}

function resolveTotalYuan(payload: Record<string, unknown>): string {
  const cents = payload.totalCents ?? payload.total_cents ?? payload.total_amount_cents;
  if (typeof cents === "number" && Number.isInteger(cents)) {
    const sign = cents < 0 ? "-" : "";
    const abs = Math.abs(cents);
    return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
  }
  const raw = readStr(payload, ["totalYuan", "total_yuan", "totalAmountYuan", "total_amount"]);
  return raw ? raw.replace(/^[¥￥]/, "") : "0.00";
}

export function ApprovalConfirmCard({ card, onAction }: Props) {
  const packets = useMemo(() => parseApprovalPackets(card.payload), [card.payload]);
  const items = useMemo(() => normalizeItems(card.payload), [card.payload]);
  const totalYuan = useMemo(() => resolveTotalYuan(card.payload), [card.payload]);
  const [selectedIds, setSelectedIds] = useState<string[]>(() => items.map((i) => i.id));
  const [armed, setArmed] = useState(false);

  if (packets.length > 0) {
    return <ApprovalPacketsDeck card={card} packets={packets} onAction={onAction} />;
  }

  const toggle = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    setArmed(false);
  };

  return (
    <Card padding={4} elevation="low">
      <VStack gap={3}>
        <HStack justify="between" align="center">
          <HStack align="center" gap={1.5}>
            <ShieldCheck className="h-4 w-4 text-accent" />
            <Text size="sm" weight="semibold">
              {card.title}
            </Text>
          </HStack>
          <Text size="sm" weight="semibold" hasTabularNumbers>
            <CountUp value={totalYuan} decimals={2} prefix="¥" />
          </Text>
        </HStack>

        <Card padding={2} variant="muted">
          <div className="divide-y divide-border">
            {items.map((item) => (
              <label
                key={item.id}
                className="flex cursor-pointer items-center justify-between gap-3 py-2 text-xs"
              >
                <span className="inline-flex min-w-0 items-center gap-2 text-primary">
                  <input
                    type="checkbox"
                    checked={selectedIds.includes(item.id)}
                    onChange={() => toggle(item.id)}
                    className="shrink-0 accent-[var(--color-accent)]"
                  />
                  <span className="truncate">{item.title}</span>
                </span>
                <Text size="xsm" weight="medium" color="secondary" hasTabularNumbers>
                  ¥{item.amountYuan}
                </Text>
              </label>
            ))}
          </div>
        </Card>

        <HStack gap={2}>
          {!armed ? (
            <Button
              variant="primary"
              size="sm"
              isDisabled={selectedIds.length === 0}
              label={`提交已选 ${selectedIds.length} 笔报销审批`}
              onClick={() => setArmed(true)}
            />
          ) : (
            <ClickSpark>
              <Button
                variant="destructive"
                size="sm"
                label="再次点击确认提交（提交后不可撤销）"
                onClick={() =>
                  onAction(
                    { card_id: card.card_id, action: "approve_submit", payload: { selectedIds } },
                    `已确认提交 ${selectedIds.length} 笔审批`,
                  )
                }
              />
            </ClickSpark>
          )}
        </HStack>
      </VStack>
    </Card>
  );
}
