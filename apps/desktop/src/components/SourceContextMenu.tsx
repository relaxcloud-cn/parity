import { Card } from "@astryxdesign/core/Card";
import { Divider } from "@astryxdesign/core/Divider";
import { Text } from "@astryxdesign/core/Text";
import {
  ArrowRightLeft,
  AtSign,
  Ban,
  Check,
  Eye,
  FileSpreadsheet,
  SlidersHorizontal,
} from "lucide-react";
import { useEffect } from "react";
import type { InvoiceRole, InvoiceRow, InvoiceStatus } from "../types/agui";

export interface SourceContextMenuState {
  row: InvoiceRow;
  x: number;
  y: number;
}

interface SourceContextMenuProps {
  menu: SourceContextMenuState | null;
  onClose: () => void;
  onMention: (row: InvoiceRow) => void;
  onEdit: (id: string) => void;
  onPreviewOriginal: (id: string) => void;
  onOpenSheet: (row: InvoiceRow) => void;
  onChangeStatus: (id: string, status: InvoiceStatus) => void;
  onChangeRole: (id: string, role: InvoiceRole) => void;
}

const ITEM_CLS =
  "flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-primary transition-colors hover:bg-accent-muted hover:text-accent";

export function SourceContextMenu({
  menu,
  onClose,
  onMention,
  onEdit,
  onPreviewOriginal,
  onOpenSheet,
  onChangeStatus,
  onChangeRole,
}: SourceContextMenuProps) {
  useEffect(() => {
    if (!menu) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const handleClick = () => onClose();
    window.addEventListener("keydown", handleKey);
    window.addEventListener("mousedown", handleClick);
    return () => {
      window.removeEventListener("keydown", handleKey);
      window.removeEventListener("mousedown", handleClick);
    };
  }, [menu, onClose]);

  if (!menu) return null;
  const { row } = menu;
  const left = Math.min(menu.x, window.innerWidth - 216);
  const top = Math.min(menu.y, window.innerHeight - 280);
  const isExcluded = row.status === "skipped_duplicate";
  const isSubstitute = row.role === "substitute";

  return (
    <div
      role="menu"
      style={{ left, top }}
      onMouseDown={(e) => e.stopPropagation()}
      className="fixed z-50 w-52"
    >
      <Card padding={1.5} elevation="high">
        <div className="truncate px-2 py-1">
          <Text size="xsm" color="secondary" hasTabularNumbers>
            {row.vendor} · ¥{row.amountYuan}
          </Text>
        </div>
        <div className="my-1">
          <Divider />
        </div>

        <button
          type="button"
          onClick={() => {
            onMention(row);
            onClose();
          }}
          className={ITEM_CLS}
        >
          <AtSign className="h-3.5 w-3.5 shrink-0" />
          在对话中 @ 提及此票
        </button>
        <button
          type="button"
          onClick={() => {
            onEdit(row.id);
            onClose();
          }}
          className={ITEM_CLS}
        >
          <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
          查看 / 编辑归类与描述
        </button>
        <button
          type="button"
          onClick={() => {
            onPreviewOriginal(row.id);
            onClose();
          }}
          className={ITEM_CLS}
        >
          <Eye className="h-3.5 w-3.5 shrink-0" />
          预览原始票据
        </button>
        <button
          type="button"
          onClick={() => {
            onOpenSheet(row);
            onClose();
          }}
          className={ITEM_CLS}
        >
          <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" />
          查看对应贴票单
        </button>

        <div className="my-1">
          <Divider />
        </div>

        {row.status !== "confirmed" && row.status !== "submitted" && (
          <button
            type="button"
            onClick={() => {
              onChangeStatus(row.id, "confirmed");
              onClose();
            }}
            className={ITEM_CLS}
          >
            <Check className="h-3.5 w-3.5 shrink-0" />
            确认可报销
          </button>
        )}
        {!isExcluded && row.status !== "submitted" && (
          <button
            type="button"
            onClick={() => {
              onChangeStatus(row.id, "skipped_duplicate");
              onClose();
            }}
            className={ITEM_CLS}
          >
            <Ban className="h-3.5 w-3.5 shrink-0" />
            排除此票（不报销）
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            onChangeRole(row.id, isSubstitute ? "normal" : "substitute");
            onClose();
          }}
          className={ITEM_CLS}
        >
          <ArrowRightLeft className="h-3.5 w-3.5 shrink-0" />
          {isSubstitute ? "恢复为正常报销票" : "标记为替票"}
        </button>
      </Card>
    </div>
  );
}
