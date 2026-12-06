import { ChevronDown, ChevronRight, RotateCcw } from "lucide-react";
import { memo, useState } from "react";
import { useWorkbenchStore } from "../lib/useWorkbenchStore";
import type { InvoiceRow } from "../types/agui";

interface Props {
  items: InvoiceRow[];
  onSelect: (id: string) => void;
  onRestore: (id: string) => void;
}

export const ExcludedInvoicesDrawer = memo(function ExcludedInvoicesDrawer({
  items,
  onSelect,
  onRestore,
}: Props) {
  const [open, setOpen] = useState(false);
  const selectedId = useWorkbenchStore((s) => (open ? s.selectedInvoiceId : null));
  if (items.length === 0) return null;

  return (
    <div className="mt-3 border-t border-black/[0.06] pt-2.5">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-[11.5px] font-medium text-[#86868b] transition hover:bg-black/[0.03] hover:text-[#424245]"
      >
        <span className="inline-flex items-center gap-1.5">
          {open ? (
            <ChevronDown className="h-3.5 w-3.5" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5" />
          )}
          <span>已排除重复（{items.length} 份）</span>
        </span>
        <span className="text-[10.5px] font-normal">{open ? "收起" : "展开核对"}</span>
      </button>

      {open && (
        <div className="mt-1 space-y-1">
          {items.map((row) => {
            const selected = row.id === selectedId;
            return (
              <div
                key={row.id}
                className={`group rounded-[12px] border px-3 py-2 opacity-75 transition hover:opacity-100 ${
                  selected
                    ? "border-[#3b5bdb]/30 bg-[#3b5bdb]/[0.05] opacity-100"
                    : "border-transparent bg-black/[0.02] hover:bg-black/[0.04]"
                }`}
              >
                <button type="button" onClick={() => onSelect(row.id)} className="w-full text-left">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[12px] font-medium text-[#6e6e73] line-through">
                      {row.vendor}
                    </span>
                    <span className="apple-num shrink-0 text-[12px] font-medium text-[#86868b] line-through">
                      ¥{row.amountYuan}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-[11px] text-[#86868b]">{row.description}</p>
                  <div className="mt-1 flex items-center justify-between text-[10.5px] text-[#86868b]">
                    <span className="apple-num truncate">{row.serviceDate}</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRestore(row.id);
                      }}
                      className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[10px] font-medium text-[#424245] opacity-0 ring-1 ring-black/[0.08] transition group-hover:opacity-100 hover:text-[#3b5bdb]"
                    >
                      <RotateCcw className="h-2.5 w-2.5" />
                      恢复报销
                    </button>
                  </div>
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
});
