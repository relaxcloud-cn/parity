import { ArrowRightLeft, Check, X } from "lucide-react";
import { useMemo, useState } from "react";
import {
  extractSubstituteCandidates,
  formatCentsYuan,
  parseCentsField,
} from "../../lib/cardParsers";
import type { AgUiCard, CardAction, SubstituteAmountMode } from "../../types/agui";

const str = (p: Record<string, unknown>, k: string, fb = "") =>
  typeof p[k] === "string" ? (p[k] as string) : fb;

export function SubstituteMatchCard({
  card,
  onAction,
}: {
  card: AgUiCard;
  onAction: (action: CardAction, label: string) => void;
}) {
  const p = card.payload;
  const expenseId = str(p, "expenseId");
  const originalPurpose = str(p, "originalPurpose", "无票支出");
  const originalDate = str(p, "originalDate", "-");
  const actualPaidCents = parseCentsField(p.actualPaidCents, str(p, "actualPaidYuan", "0.00"));
  const candidates = useMemo(() => extractSubstituteCandidates(p.candidates), [p.candidates]);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(
    () => new Set(candidates.map((c) => c.id)),
  );
  const [amountMode, setAmountMode] = useState<SubstituteAmountMode>("actual_paid");
  const [purpose, setPurpose] = useState(originalPurpose);

  const chosen = candidates.filter((c) => selectedIds.has(c.id));
  const totalFaceCents = chosen.reduce((s, c) => s + c.faceCents, 0);
  const finalCents =
    amountMode === "ticket_face" ? totalFaceCents : Math.min(actualPaidCents, totalFaceCents);
  const diffCents = totalFaceCents - actualPaidCents;

  const toggle = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleConfirm = () => {
    if (chosen.length === 0) return;
    const modeText = amountMode === "actual_paid" ? "按实付" : "按票面";
    onAction(
      {
        card_id: card.card_id,
        action: "confirm_substitute_pair",
        payload: {
          expenseId,
          substituteIds: chosen.map((c) => c.id),
          amountMode,
          reimburseDescription: purpose.trim() || originalPurpose,
        },
      },
      `已确认替票冲抵（${modeText} ¥${formatCentsYuan(finalCents)} · ${chosen.length} 张替票）`,
    );
  };

  return (
    <div className="rounded-[16px] border border-[#5856d6]/25 bg-[#f8f7ff] p-4 shadow-[0_1px_4px_rgba(88,86,214,0.08)]">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#1d1d1f]">
          <ArrowRightLeft className="h-4 w-4 text-[#5856d6]" />
          {card.title}
        </span>
        <span className="rounded-full bg-[#5856d6]/12 px-2 py-0.5 text-[10.5px] font-medium text-[#4240b3]">
          仅限替票池
        </span>
      </div>

      <div className="mt-2.5 rounded-xl border border-black/[0.06] bg-white px-3 py-2 text-[12px]">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-[#86868b]">
            原无票支出 · {originalDate}
          </span>
          <span className="apple-num text-[14px] font-semibold text-[#1d1d1f]">
            实付 ¥{formatCentsYuan(actualPaidCents)}
          </span>
        </div>
        <input
          value={purpose}
          onChange={(e) => setPurpose(e.target.value)}
          placeholder="填写写入贴票单的原消费事由"
          className="mt-1.5 w-full rounded-lg border border-black/[0.08] bg-[#fbfbfd] px-2.5 py-1 text-[12px] text-[#1d1d1f] outline-none focus:border-[#5856d6]"
        />
      </div>

      <div className="mt-2.5 space-y-1.5">
        {candidates.map((c) => {
          const checked = selectedIds.has(c.id);
          return (
            <label
              key={c.id}
              className={`flex cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2 text-[12px] ${
                checked
                  ? "border-[#5856d6]/35 bg-white"
                  : "border-black/[0.06] bg-white/50 opacity-60"
              }`}
            >
              <div className="flex min-w-0 items-center gap-2">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggle(c.id)}
                  className="h-3.5 w-3.5 shrink-0 accent-[#5856d6]"
                />
                <div className="min-w-0">
                  <div className="truncate font-medium text-[#1d1d1f]">{c.vendor}</div>
                  <div className="text-[11px] text-[#86868b]">
                    {c.date}
                    {c.invoiceNumber ? ` · 票号 ${c.invoiceNumber.slice(-8)}` : ""}
                  </div>
                </div>
              </div>
              <span className="apple-num shrink-0 font-semibold text-[#1d1d1f]">
                票面 ¥{formatCentsYuan(c.faceCents)}
              </span>
            </label>
          );
        })}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/80 px-3 py-2 text-[11.5px]">
        <span className="text-[#6e6e73]">
          票面{" "}
          <strong className="apple-num text-[#1d1d1f]">¥{formatCentsYuan(totalFaceCents)}</strong>
          {diffCents > 0
            ? `（超出 ¥${formatCentsYuan(diffCents)}）`
            : diffCents < 0
              ? `（尚差 ¥${formatCentsYuan(-diffCents)}）`
              : "（一致）"}
        </span>
        <div className="flex rounded-full bg-black/[0.05] p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => setAmountMode("actual_paid")}
            className={`rounded-full px-2.5 py-0.5 font-medium ${
              amountMode === "actual_paid" ? "bg-white text-[#1d1d1f] shadow-2xs" : "text-[#6e6e73]"
            }`}
          >
            按实付 ¥{formatCentsYuan(Math.min(actualPaidCents, totalFaceCents))}
          </button>
          <button
            type="button"
            onClick={() => setAmountMode("ticket_face")}
            className={`rounded-full px-2.5 py-0.5 font-medium ${
              amountMode === "ticket_face" ? "bg-white text-[#1d1d1f] shadow-2xs" : "text-[#6e6e73]"
            }`}
          >
            按票面 ¥{formatCentsYuan(totalFaceCents)}
          </button>
        </div>
      </div>

      <div className="mt-3 flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={() =>
            onAction(
              { card_id: card.card_id, action: "cancel_substitute_pair", payload: { expenseId } },
              "暂不配对替票",
            )
          }
          className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11.5px] font-medium text-[#6e6e73] hover:bg-black/[0.05]"
        >
          <X className="h-3.5 w-3.5" />
          暂不配对
        </button>
        <button
          type="button"
          disabled={chosen.length === 0}
          onClick={handleConfirm}
          className="inline-flex items-center gap-1 rounded-full bg-[#5856d6] px-3.5 py-1.5 text-[11.5px] font-medium text-white hover:bg-[#4947c5] disabled:opacity-40"
        >
          <Check className="h-3.5 w-3.5" />
          确认冲抵（报销 ¥{formatCentsYuan(finalCents)}）
        </button>
      </div>
    </div>
  );
}
