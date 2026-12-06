import { Button } from "@astryxdesign/core/Button";
import { Eye, Paperclip } from "lucide-react";
import { useWorkbenchStore } from "../lib/useWorkbenchStore";
import type { InvoiceRow } from "../types/agui";

export function PacketAttachmentsBar({
  invoiceIds,
  invoices,
}: {
  invoiceIds: string[];
  invoices: InvoiceRow[];
}) {
  const openOriginalPreview = useWorkbenchStore((s) => s.openOriginalPreview);
  if (invoiceIds.length === 0) return null;

  const byId = new Map(invoices.map((inv) => [inv.id, inv]));
  const matched = invoiceIds
    .map((id) => byId.get(id))
    .filter((inv): inv is InvoiceRow => inv !== undefined);
  const itineraryCount = matched.filter((inv) => inv.hasItinerary).length;

  return (
    <div className="rounded-xl border border-border bg-muted/40 px-3 py-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-secondary">
          <Paperclip className="h-3.5 w-3.5 text-accent" />
          随单上传原件（{invoiceIds.length} 份发票
          {itineraryCount > 0 ? ` + ${itineraryCount} 份行程单` : ""}）
        </span>
        <button
          type="button"
          onClick={() => openOriginalPreview(invoiceIds)}
          className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium text-accent transition-colors hover:bg-[var(--color-accent-muted)]"
        >
          <Eye className="h-3 w-3" />
          预览全部原件
        </button>
      </div>
      {matched.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {matched.map((inv) => (
            <button
              key={inv.id}
              type="button"
              onClick={() => openOriginalPreview([inv.id])}
              title="点击预览发票原件"
              className="inline-flex max-w-[260px] items-center gap-1.5 rounded-lg border border-border bg-card px-2 py-1 text-[11px] text-primary transition-colors hover:border-[var(--color-accent)]/50 hover:text-accent"
            >
              <span className="truncate">{inv.vendor || inv.description || "票据原件"}</span>
              <span className="tabular-nums shrink-0 text-secondary">¥{inv.amountYuan}</span>
              {inv.hasItinerary && (
                <span className="shrink-0 rounded bg-[var(--color-accent-muted)] px-1 text-[10px] text-accent">
                  +行程单
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function PacketSubmitBar({
  disabledSingle,
  armedSingle,
  armedAll,
  submitting,
  batchProgress,
  remainingCount,
  onArmSingle,
  onSubmitSingle,
  onArmAll,
  onSubmitAll,
}: {
  disabledSingle: boolean;
  armedSingle: boolean;
  armedAll: boolean;
  submitting: boolean;
  batchProgress: string | null;
  remainingCount: number;
  onArmSingle: () => void;
  onSubmitSingle: () => void;
  onArmAll: () => void;
  onSubmitAll: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
      <span className="min-w-0 text-[11px] text-secondary">
        如需调整拆单或字段，可直接微调或在下方对话告诉我
      </span>
      <div className="flex shrink-0 items-center gap-2">
        {remainingCount >= 2 &&
          (!armedAll ? (
            <Button
              variant="secondary"
              size="sm"
              isDisabled={submitting}
              label={`全部提交（剩余 ${remainingCount} 单）`}
              onClick={onArmAll}
            />
          ) : (
            <Button
              variant="destructive"
              size="sm"
              isDisabled={submitting}
              label={batchProgress ?? `确认全部提交 ${remainingCount} 单（不可撤销）`}
              onClick={onSubmitAll}
            />
          ))}
        {!armedSingle ? (
          <Button
            variant="primary"
            size="sm"
            isDisabled={submitting || disabledSingle}
            label="确认无误，提交本单"
            onClick={onArmSingle}
          />
        ) : (
          <Button
            variant="destructive"
            size="sm"
            isDisabled={submitting}
            label={submitting ? "正在提交…" : "再次点击确认提交（不可撤销）"}
            onClick={onSubmitSingle}
          />
        )}
      </div>
    </div>
  );
}
