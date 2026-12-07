import { ShieldCheck } from "lucide-react";
import { useMemo, useState } from "react";
import {
  type ApprovalPreviewField,
  reopenFeishuApproval,
  submitFeishuApproval,
} from "../lib/approvalApi";
import {
  type AgUiApprovalPacket,
  deriveSubmittedMap,
  mergeFieldOptions,
  parseApprovalPackets,
} from "../lib/approvalPacketParser";
import { useWorkbenchStore } from "../lib/useWorkbenchStore";
import type { AgUiCard, CardAction } from "../types/agui";
import { ApprovalFieldPreview } from "./ApprovalFieldPreview";
import {
  PacketAttachmentsBar,
  PacketSubmitBar,
  PacketSubmittedBanner,
  useFeishuFieldOptions,
} from "./ApprovalPacketAttachments";
import { FeishuErrorActionCard } from "./FeishuErrorActionCard";
import { GlareHover } from "./ui/GlareHover";
import { Stack } from "./ui/Stack";

export { type AgUiApprovalPacket, parseApprovalPackets };

const ACCENT_PALETTE = [
  "bg-card border-[var(--color-accent)]/35",
  "bg-card border-border",
  "bg-card border-border",
  "bg-card border-border",
];

interface Props {
  card: AgUiCard;
  packets: AgUiApprovalPacket[];
  onAction: (action: CardAction, label: string) => void;
}

export function ApprovalPacketsDeck({ card, packets, onAction }: Props) {
  const hydrateFromBackend = useWorkbenchStore((s) => s.hydrateFromBackend);
  const invoices = useWorkbenchStore((s) => s.invoices);
  const setActiveNav = useWorkbenchStore((s) => s.setActiveNav);
  const [activeIdx, setActiveIdx] = useState(0);
  const [fieldEdits, setFieldEdits] = useState<Record<string, ApprovalPreviewField[]>>({});
  const [submittedMap, setSubmittedMap] = useState<Record<string, string>>({});
  const [armedKey, setArmedKey] = useState<string | null>(null);
  const [armedAll, setArmedAll] = useState(false);
  const [submittingKey, setSubmittingKey] = useState<string | null>(null);
  const [reopeningKey, setReopeningKey] = useState<string | null>(null);
  const [reopenNotice, setReopenNotice] = useState<string | null>(null);
  const [batchProgress, setBatchProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const schemaOpts = useFeishuFieldOptions();

  const safeIdx = activeIdx < packets.length ? activeIdx : 0;
  const active = packets[safeIdx];
  const activeFields = useMemo(
    () => mergeFieldOptions(active ? (fieldEdits[active.key] ?? active.fields) : [], schemaOpts),
    [active, fieldEdits, schemaOpts],
  );
  const effectiveSubmittedMap = useMemo(
    () => deriveSubmittedMap(packets, invoices, submittedMap),
    [packets, invoices, submittedMap],
  );
  const activeCode = active ? effectiveSubmittedMap[active.key] : undefined;
  const submittedCount = Object.keys(effectiveSubmittedMap).length;
  const remainingPackets = packets.filter((p) => !effectiveSubmittedMap[p.key]);
  const allDone = submittedCount >= packets.length && packets.length > 0;

  const grandTotal = useMemo(() => {
    const raw = card.payload.totalYuan;
    return typeof raw === "string" && raw ? raw : (active?.totalYuan ?? "0.00");
  }, [card.payload.totalYuan, active?.totalYuan]);

  const selectPacket = (idx: number) => {
    setActiveIdx(idx);
    setArmedKey(null);
    setArmedAll(false);
    setError(null);
    setReopenNotice(null);
  };

  const updateField = (packetKey: string, fieldId: string, value: unknown) => {
    setFieldEdits((prev) => {
      const base = prev[packetKey] ?? packets.find((p) => p.key === packetKey)?.fields ?? [];
      return {
        ...prev,
        [packetKey]: base.map((f) => (f.id === fieldId ? { ...f, value } : f)),
      };
    });
    setArmedKey(null);
    setArmedAll(false);
  };

  const buildFormJson = (pkt: AgUiApprovalPacket) => {
    const currentFields = fieldEdits[pkt.key] ?? pkt.fields;
    const submitWidgets = currentFields
      .filter((f) => f.widgetType !== "formula" && f.widgetType !== "attachmentV2")
      .map((f) => ({ id: f.id, type: f.widgetType, value: f.value }));
    return submitWidgets.length > 0 ? JSON.stringify(submitWidgets) : undefined;
  };

  const emitAllSubmittedIfDone = (nextMap: Record<string, string>) => {
    if (Object.keys(nextMap).length < packets.length) return;
    onAction(
      {
        card_id: card.card_id,
        action: "confirm_approval",
        payload: {
          submittedCodes: Object.values(nextMap),
          invoiceIds: packets.flatMap((p) => p.invoiceIds),
        },
      },
      `已完成全部 ${packets.length} 单飞书审批提交`,
    );
  };

  const handleSubmitPacket = async (pkt: AgUiApprovalPacket) => {
    setSubmittingKey(pkt.key);
    setError(null);
    setReopenNotice(null);
    try {
      const res = await submitFeishuApproval(pkt.invoiceIds, buildFormJson(pkt));
      const nextMap = { ...effectiveSubmittedMap, [pkt.key]: res.instanceCode };
      setSubmittedMap(nextMap);
      setArmedKey(null);
      setArmedAll(false);
      await hydrateFromBackend();
      emitAllSubmittedIfDone(nextMap);
      const nextPendingIdx = packets.findIndex((p) => !nextMap[p.key]);
      if (nextPendingIdx >= 0) setActiveIdx(nextPendingIdx);
    } catch (err) {
      setError(err instanceof Error ? err.message : "提交飞书审批失败");
      setArmedKey(null);
    } finally {
      setSubmittingKey(null);
    }
  };

  const handleReopenPacket = async (pkt: AgUiApprovalPacket, code: string) => {
    setReopeningKey(pkt.key);
    setError(null);
    setReopenNotice(null);
    try {
      const res = await reopenFeishuApproval({
        ...(code && code !== "已提交" ? { instanceCode: code } : {}),
        invoiceIds: pkt.invoiceIds,
        cancelRemote: true,
      });
      setSubmittedMap((prev) => {
        const next = { ...prev };
        delete next[pkt.key];
        return next;
      });
      setArmedKey(null);
      setArmedAll(false);
      setReopenNotice(`${res.remoteNotice}，请修改字段后重新提交。`);
      await hydrateFromBackend();
    } catch (err) {
      setError(err instanceof Error ? err.message : "撤回审批失败");
    } finally {
      setReopeningKey(null);
    }
  };

  const handleSubmitAllRemaining = async () => {
    const pending = packets
      .map((pkt, idx) => ({ pkt, idx }))
      .filter(({ pkt }) => !effectiveSubmittedMap[pkt.key]);
    if (pending.length === 0) return;
    setError(null);
    let nextMap = { ...effectiveSubmittedMap };
    try {
      for (const [i, { pkt, idx }] of pending.entries()) {
        setActiveIdx(idx);
        setSubmittingKey(pkt.key);
        setBatchProgress(`正在提交 ${i + 1}/${pending.length}…`);
        const res = await submitFeishuApproval(pkt.invoiceIds, buildFormJson(pkt));
        nextMap = { ...nextMap, [pkt.key]: res.instanceCode };
        setSubmittedMap(nextMap);
      }
      await hydrateFromBackend();
      emitAllSubmittedIfDone(nextMap);
    } catch (err) {
      setError(err instanceof Error ? err.message : "批量提交飞书审批失败");
    } finally {
      setSubmittingKey(null);
      setBatchProgress(null);
      setArmedAll(false);
      setArmedKey(null);
    }
  };

  return (
    <div className="overflow-hidden rounded-lg border border-border bg-card shadow-xs">
      <div className="flex items-center justify-between border-b border-border bg-muted/60 px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-[var(--color-accent-muted)] text-accent">
            <ShieldCheck className="h-4 w-4" />
          </span>
          <div>
            <div className="text-[13px] font-semibold text-primary">{card.title}</div>
            <div className="tabular-nums text-[11px] text-secondary">
              智能拆为 {packets.length} 单 · 已提交 {submittedCount}/{packets.length} 单 · 合计 ¥
              {grandTotal}
            </div>
          </div>
        </div>
        {active && (
          <div className="text-right">
            <div className="text-[10px] text-secondary">当前单合计</div>
            <div className="tabular-nums text-[16px] font-bold text-primary">
              ¥{active.totalYuan}
            </div>
          </div>
        )}
      </div>

      <div className="flex flex-col">
        <div className="flex flex-col items-center gap-4 border-b border-border bg-muted/40 px-4 py-4 sm:flex-row sm:items-center">
          <div className="flex shrink-0 flex-col items-center sm:w-[236px]">
            <div className="h-[132px] w-[236px]">
              <Stack
                key={packets.map((p) => p.key).join("|")}
                layout="fan"
                spread={0.62}
                depth={0.35}
                radius={14}
                tilt={20}
                sendToBackOnClick
                activeIndex={safeIdx}
                onChange={selectPacket}
                cards={packets.map((pkt, idx) => {
                  const done = Boolean(effectiveSubmittedMap[pkt.key]);
                  const accent = ACCENT_PALETTE[idx % ACCENT_PALETTE.length];
                  return (
                    <GlareHover key={pkt.key} className="h-full rounded-2xl">
                      <div
                        className={`flex h-full flex-col justify-between rounded-2xl border p-3.5 ${accent}`}
                        style={{
                          backgroundImage:
                            idx === safeIdx
                              ? "linear-gradient(135deg, var(--color-background-card) 0%, var(--color-accent-muted) 100%)"
                              : "linear-gradient(135deg, var(--color-background-card) 0%, var(--color-background-muted) 100%)",
                        }}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="truncate rounded-full border border-border/70 bg-card/90 px-2 py-0.5 text-[10.5px] font-semibold text-primary shadow-2xs">
                            {pkt.label}
                          </span>
                          <span className="tabular-nums shrink-0 text-[10.5px] text-secondary">
                            {done ? "✓ 已提交" : `${idx + 1}/${packets.length}`}
                          </span>
                        </div>
                        <div>
                          <div className="tabular-nums text-[21px] font-bold tracking-tight text-primary">
                            ¥{pkt.totalYuan}
                          </div>
                          <div className="mt-1 flex items-center justify-between text-[10.5px] text-secondary">
                            <span>{pkt.itemCount} 笔票据</span>
                            {pkt.dateRange && (
                              <span className="tabular-nums truncate">{pkt.dateRange}</span>
                            )}
                          </div>
                        </div>
                      </div>
                    </GlareHover>
                  );
                })}
              />
            </div>

            {packets.length > 1 && (
              <div className="mt-2.5 flex items-center gap-1.5 text-[10.5px] text-secondary">
                {packets.map((p, idx) => (
                  <span
                    key={p.key}
                    className={`h-1.5 rounded-full transition-all ${
                      idx === safeIdx ? "w-4 bg-[var(--color-accent)]" : "w-1.5 bg-border"
                    }`}
                  />
                ))}
                <span className="ml-1">拖拽或点击叠卡切换</span>
              </div>
            )}
          </div>

          <div className="w-full min-w-0 flex-1 space-y-1.5">
            {packets.map((pkt, idx) => {
              const isCurrent = idx === safeIdx;
              const done = Boolean(effectiveSubmittedMap[pkt.key]);
              const edited = Boolean(fieldEdits[pkt.key]);
              return (
                <button
                  key={pkt.key}
                  type="button"
                  onClick={() => selectPacket(idx)}
                  className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-[11.5px] transition-colors ${
                    isCurrent
                      ? "border-[var(--color-accent)]/40 bg-card shadow-2xs"
                      : "border-transparent bg-muted/60 text-secondary hover:bg-card/80"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className={`tabular-nums inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold ${
                        done
                          ? "bg-[var(--color-success-muted)] text-[var(--color-on-success-muted)]"
                          : isCurrent
                            ? "bg-[var(--color-accent)] text-[var(--color-on-accent)]"
                            : "bg-muted text-secondary"
                      }`}
                    >
                      {done ? "✓" : idx + 1}
                    </span>
                    <span className="truncate font-medium text-primary">{pkt.label}</span>
                    {edited && !done && (
                      <span className="shrink-0 rounded-full bg-[var(--color-accent-muted)] px-1.5 py-0.5 text-[9.5px] font-medium text-accent">
                        已微调
                      </span>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="text-[10.5px] text-secondary">{pkt.itemCount} 笔</span>
                    <span className="tabular-nums font-semibold text-primary">
                      ¥{pkt.totalYuan}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="min-w-0 space-y-3.5 p-4">
          {error && (
            <FeishuErrorActionCard
              error={error}
              retrying={submittingKey !== null}
              {...(active && !activeCode ? { onRetry: () => void handleSubmitPacket(active) } : {})}
              onOpenSettings={() => setActiveNav("settings")}
            />
          )}

          {reopenNotice && !error && (
            <div className="rounded-lg border border-border bg-muted/60 px-3 py-2 text-[11.5px] text-secondary">
              {reopenNotice}
            </div>
          )}

          {active && activeCode ? (
            <PacketSubmittedBanner
              label={active.label}
              code={activeCode}
              allDone={allDone}
              reopening={reopeningKey !== null}
              onReopen={() => void handleReopenPacket(active, activeCode)}
            />
          ) : (
            active && (
              <>
                <ApprovalFieldPreview
                  fields={activeFields}
                  onChangeField={(fid, val) => updateField(active.key, fid, val)}
                />
                <PacketAttachmentsBar invoiceIds={active.invoiceIds} invoices={invoices} />
                <PacketSubmitBar
                  disabledSingle={active.invoiceIds.length === 0}
                  armedSingle={armedKey === active.key}
                  armedAll={armedAll}
                  submitting={submittingKey !== null}
                  batchProgress={batchProgress}
                  remainingCount={remainingPackets.length}
                  onArmSingle={() => {
                    setArmedKey(active.key);
                    setArmedAll(false);
                  }}
                  onSubmitSingle={() => void handleSubmitPacket(active)}
                  onArmAll={() => {
                    setArmedAll(true);
                    setArmedKey(null);
                  }}
                  onSubmitAll={() => void handleSubmitAllRemaining()}
                />
              </>
            )
          )}
        </div>
      </div>
    </div>
  );
}
