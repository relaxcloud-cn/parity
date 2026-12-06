import { Check, Layers, Loader2, Paperclip, Send } from "lucide-react";
import type { ApprovalPreviewAttachment } from "../lib/approvalApi";
import type { InvoiceRow } from "../types/agui";
import { Stack } from "./ui/Stack";

type ExpenseSubject = "交通费" | "餐费" | "住宿费" | "其他";

const SUBJECT_ACCENT: Record<ExpenseSubject | "mixed", string> = {
  交通费: "from-[#ffffff] via-[#f5f8ff] to-[#e4ecff] border-accent",
  餐费: "from-[#ffffff] via-[#fffaf0] to-[#fdecc8] border-[#f59e0b]/35",
  住宿费: "from-[#ffffff] via-[#f2fbf7] to-[#d9f5e8] border-[#10b981]/35",
  其他: "from-[#ffffff] via-[#f8f5ff] to-[#ebe4ff] border-[#7c3aed]/30",
  mixed: "from-[#ffffff] via-[#f5f8ff] to-[#e4ecff] border-accent",
};

export interface ApprovalPacket {
  key: string;
  label: string;
  subject: ExpenseSubject | "mixed";
  clientLabel: string;
  invoices: InvoiceRow[];
  totalYuan: string;
  dateRange: string;
}

function inferInvoiceSubject(inv: InvoiceRow): ExpenseSubject {
  const text = `${inv.vendor} ${inv.description}`.toLowerCase();
  if (
    [
      "滴滴",
      "打车",
      "网约车",
      "出租",
      "铁路",
      "高铁",
      "火车",
      "客票",
      "航空",
      "机票",
      "地铁",
      "高速",
      "停车",
      "uber",
      "grab",
      "taxi",
    ].some((k) => text.includes(k))
  ) {
    return "交通费";
  }
  if (
    ["餐", "饭", "美食", "咖啡", "茶饮", "外卖", "酒楼", "招待"].some((k) => text.includes(k)) ||
    inv.category === "entertainment"
  ) {
    return "餐费";
  }
  if (["酒店", "宾馆", "旅馆", "民宿", "住宿", "hotel"].some((k) => text.includes(k))) {
    return "住宿费";
  }
  return "其他";
}

function sumYuan(invoices: InvoiceRow[]): string {
  const cents = invoices.reduce((acc, inv) => {
    const num = Number.parseFloat(inv.amountYuan);
    return acc + (Number.isFinite(num) ? Math.round(num * 100) : 0);
  }, 0);
  return (cents / 100).toFixed(2);
}

function formatDateRange(invoices: InvoiceRow[]): string {
  const dates = invoices
    .map((i) => i.serviceDate)
    .filter((d) => d && d !== "-")
    .sort();
  const first = dates[0];
  const last = dates[dates.length - 1];
  if (!first || !last) return "日期未标注";
  if (first === last) return first;
  return `${first} ~ ${last}`;
}

export function buildApprovalPackets(
  candidates: InvoiceRow[],
  mergeAll: boolean,
): ApprovalPacket[] {
  if (candidates.length === 0) return [];
  if (mergeAll) {
    return [
      {
        key: "all",
        label: "合并报销单",
        subject: "mixed",
        clientLabel: "全部",
        invoices: candidates,
        totalYuan: sumYuan(candidates),
        dateRange: formatDateRange(candidates),
      },
    ];
  }
  const groups = new Map<
    string,
    { subject: ExpenseSubject; clientLabel: string; invoices: InvoiceRow[] }
  >();
  for (const inv of candidates) {
    const subject = inferInvoiceSubject(inv);
    const client = inv.projectName?.trim() || "无";
    const key = `${subject}::${client}`;
    const existing = groups.get(key);
    if (existing) {
      existing.invoices.push(inv);
    } else {
      groups.set(key, { subject, clientLabel: client, invoices: [inv] });
    }
  }
  return Array.from(groups.entries()).map(([key, g]) => ({
    key,
    label: g.clientLabel === "无" ? g.subject : `${g.subject} · ${g.clientLabel}`,
    subject: g.subject,
    clientLabel: g.clientLabel,
    invoices: g.invoices,
    totalYuan: sumYuan(g.invoices),
    dateRange: formatDateRange(g.invoices),
  }));
}

interface SidebarProps {
  packets: ApprovalPacket[];
  activePacketIdx: number;
  mergeAll: boolean;
  canSplit: boolean;
  selectedIds: string[];
  attachments: ApprovalPreviewAttachment[];
  disabled?: boolean;
  onToggleMerge: (merge: boolean) => void;
  onPacketChange: (index: number) => void;
  onChangeSelected: (nextIds: string[]) => void;
}

export function ApprovalPacketSidebar({
  packets,
  activePacketIdx,
  mergeAll,
  canSplit,
  selectedIds,
  attachments,
  disabled,
  onToggleMerge,
  onPacketChange,
  onChangeSelected,
}: SidebarProps) {
  const activePacket = packets[activePacketIdx] ?? packets[0];
  const selectedSet = new Set(selectedIds);
  const attachMap = new Map(attachments.map((a) => [a.invoiceId, a]));

  const toggleInvoice = (id: string) => {
    if (disabled) return;
    if (selectedSet.has(id)) {
      onChangeSelected(selectedIds.filter((x) => x !== id));
    } else {
      onChangeSelected([...selectedIds, id]);
    }
  };

  return (
    <aside className="flex w-full shrink-0 flex-col border-b border-border bg-muted/80 p-4 md:w-[320px] md:border-r md:border-b-0">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-primary">
          <Layers className="h-3.5 w-3.5 text-accent" />
          待提审批单（{packets.length} 单）
        </span>
        {canSplit && (
          <div className="inline-flex rounded-full bg-muted p-0.5 text-[10.5px]">
            <button
              type="button"
              disabled={disabled}
              onClick={() => onToggleMerge(false)}
              className={`rounded-full px-2 py-0.5 font-medium ${
                !mergeAll ? "bg-card text-primary shadow-2xs" : "text-secondary"
              }`}
            >
              按类拆单
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onToggleMerge(true)}
              className={`rounded-full px-2 py-0.5 font-medium ${
                mergeAll ? "bg-card text-primary shadow-2xs" : "text-secondary"
              }`}
            >
              合并
            </button>
          </div>
        )}
      </div>

      {packets.length > 0 && (
        <div className="mt-4">
          <div className="mx-auto h-[148px] w-full max-w-[252px]">
            <Stack
              key={packets.map((p) => p.key).join("|")}
              layout="fan"
              spread={0.65}
              depth={0.35}
              radius={16}
              tilt={22}
              sendToBackOnClick
              onChange={onPacketChange}
              cards={packets.map((pkt, idx) => {
                const accent = SUBJECT_ACCENT[pkt.subject];
                return (
                  <div
                    key={pkt.key}
                    className={`flex h-full flex-col justify-between rounded-2xl border bg-gradient-to-br p-4 ${accent}`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="rounded-full bg-surface px-2.5 py-0.5 text-[11px] font-semibold text-primary shadow-2xs">
                        {pkt.label}
                      </span>
                      <span className="tabular-nums text-[11px] font-medium text-secondary">
                        第 {idx + 1} / {packets.length} 单
                      </span>
                    </div>
                    <div>
                      <div className="tabular-nums text-[24px] font-bold tracking-tight text-primary">
                        ¥{pkt.totalYuan}
                      </div>
                      <div className="mt-1 flex items-center justify-between text-[11px] text-secondary">
                        <span>共 {pkt.invoices.length} 笔票据</span>
                        <span className="tabular-nums truncate">{pkt.dateRange}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            />
          </div>
          {packets.length > 1 && (
            <div className="mt-3 flex items-center justify-center gap-2 text-[10.5px] text-secondary">
              <div className="flex items-center gap-1">
                {packets.map((p, idx) => (
                  <span
                    key={p.key}
                    className={`h-1.5 rounded-full transition-all ${
                      idx === activePacketIdx ? "w-4 bg-accent-bg" : "w-1.5 bg-black/15"
                    }`}
                  />
                ))}
              </div>
              <span>拖拽或点击顶部卡片翻到下一单</span>
            </div>
          )}
        </div>
      )}

      {activePacket && (
        <div className="mt-4 flex min-h-0 flex-1 flex-col">
          <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium text-secondary">
            <span>
              本单包含票据（已选 {selectedIds.length}/{activePacket.invoices.length}）
            </span>
            <span className="inline-flex items-center gap-1 text-[10.5px] text-secondary">
              <Paperclip className="h-3 w-3" />
              原件随单上传
            </span>
          </div>
          <div className="flex-1 space-y-1.5 overflow-y-auto pr-0.5">
            {activePacket.invoices.map((inv) => {
              const checked = selectedSet.has(inv.id);
              const att = attachMap.get(inv.id);
              return (
                <button
                  key={inv.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => toggleInvoice(inv.id)}
                  className={`transition-colors flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-[11.5px] ${
                    checked
                      ? "bg-card text-primary shadow-2xs ring-1 ring-[#3b5bdb]/20"
                      : "bg-transparent text-secondary hover:bg-card/60"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                        checked
                          ? "border-accent bg-accent-bg text-white"
                          : "border-black/20 bg-card"
                      }`}
                    >
                      {checked && <Check className="h-2.5 w-2.5" />}
                    </span>
                    <div className="min-w-0">
                      <div className="truncate font-medium">{inv.vendor}</div>
                      <div className="tabular-nums mt-0.5 flex items-center gap-1.5 text-[10.5px] text-secondary">
                        <span>{inv.serviceDate}</span>
                        {att && (
                          <span className={att.exists ? "text-success" : "text-warning"}>
                            · {att.exists ? "有原件" : "缺原件"}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <span className="tabular-nums shrink-0 font-semibold">¥{inv.amountYuan}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </aside>
  );
}

export function ApprovalModalFooter({
  submitted,
  remainingCount,
  canSubmit,
  armed,
  submitting,
  onClose,
  onContinueNext,
  onArm,
  onSubmit,
}: {
  submitted: boolean;
  remainingCount: number;
  canSubmit: boolean;
  armed: boolean;
  submitting: boolean;
  onClose: () => void;
  onContinueNext: () => void;
  onArm: () => void;
  onSubmit: () => void;
}) {
  return (
    <div className="flex items-center justify-between border-t border-border bg-muted px-5 py-3">
      <button
        type="button"
        onClick={onClose}
        className="rounded-full px-4 py-1.5 text-[12px] font-medium text-secondary hover:bg-muted"
      >
        {submitted ? "完成关闭" : "取消"}
      </button>

      {submitted && remainingCount > 0 && (
        <button
          type="button"
          onClick={onContinueNext}
          className="transition-colors inline-flex items-center gap-1.5 rounded-full bg-accent-bg px-5 py-1.5 text-[12px] font-medium text-white hover:bg-accent-bg"
        >
          <Send className="h-3.5 w-3.5" />
          继续提交下一单（剩余 {remainingCount} 笔）
        </button>
      )}

      {!submitted && canSubmit && (
        <div>
          {!armed ? (
            <button
              type="button"
              disabled={submitting}
              onClick={onArm}
              className="transition-colors inline-flex items-center gap-1.5 rounded-full bg-accent-bg px-5 py-1.5 text-[12px] font-medium text-white hover:bg-accent-bg"
            >
              <Send className="h-3.5 w-3.5" />
              确认无误，提交本单审批
            </button>
          ) : (
            <button
              type="button"
              disabled={submitting}
              onClick={onSubmit}
              className="transition-colors inline-flex items-center gap-1.5 rounded-full bg-error px-5 py-1.5 text-[12px] font-medium text-white hover:bg-[#e02e24] disabled:opacity-50"
            >
              {submitting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              {submitting ? "正在上传附件并提交…" : "再次点击确认提交（不可撤销）"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
