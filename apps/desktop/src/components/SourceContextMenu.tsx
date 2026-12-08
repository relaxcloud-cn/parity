import type { ContextMenuOption } from "@astryxdesign/core/ContextMenu";
import {
  ArrowRightLeft,
  AtSign,
  Ban,
  Check,
  Eye,
  FileSpreadsheet,
  Inbox,
  RotateCcw,
} from "lucide-react";
import { useWorkbenchStore } from "../lib/useWorkbenchStore";
import type { InvoiceRole, InvoiceRow, InvoiceStatus } from "../types/agui";

export interface InvoiceMenuActions {
  onMention: (row: InvoiceRow) => void;
  onPreviewOriginal: (id: string) => void;
  onOpenSheet: (row: InvoiceRow) => void;
  onChangeStatus: (id: string, status: InvoiceStatus) => void;
  onChangeRole: (id: string, role: InvoiceRole) => void;
  onReopenSubmitted: (row: InvoiceRow) => void;
  onReturnToInbox: (row: InvoiceRow) => void;
}

export function buildInvoiceMenuItems(
  row: InvoiceRow,
  actions: InvoiceMenuActions,
): ContextMenuOption[] {
  const isExcluded = row.status === "skipped_duplicate";
  const isSubstitute = row.role === "substitute";
  const canConfirm = row.status !== "confirmed" && row.status !== "submitted";

  const statusItems: ContextMenuOption[] = [];
  if (canConfirm) {
    statusItems.push({
      id: "confirm",
      label: "确认可报销",
      icon: <Check size={14} />,
      onClick: () => actions.onChangeStatus(row.id, "confirmed"),
    });
  }
  if (row.status === "submitted") {
    statusItems.push({
      id: "reopen-submitted",
      label: "撤回并改回可报销",
      icon: <RotateCcw size={14} />,
      onClick: () => actions.onReopenSubmitted(row),
    });
  }
  const enableSubstitute =
    useWorkbenchStore.getState().config?.workflow?.enableSubstituteInvoices ?? true;
  if (enableSubstitute || isSubstitute) {
    statusItems.push({
      id: "toggle-role",
      label: isSubstitute ? "恢复为正常票" : "标记为替票",
      icon: <ArrowRightLeft size={14} />,
      onClick: () => actions.onChangeRole(row.id, isSubstitute ? "normal" : "substitute"),
    });
  }
  if (!isExcluded && row.status !== "submitted") {
    statusItems.push({
      id: "return-inbox",
      label: "放回待报销票夹",
      icon: <Inbox size={14} />,
      onClick: () => actions.onReturnToInbox(row),
    });
    statusItems.push({
      id: "exclude",
      label: "排除此票（不报销）",
      icon: <Ban size={14} />,
      variant: "destructive",
      onClick: () => actions.onChangeStatus(row.id, "skipped_duplicate"),
    });
  }

  return [
    {
      id: "mention",
      label: "在对话中 @ 提及",
      icon: <AtSign size={14} />,
      onClick: () => actions.onMention(row),
    },
    {
      id: "preview",
      label: "预览原始票据",
      icon: <Eye size={14} />,
      onClick: () => actions.onPreviewOriginal(row.id),
    },
    {
      id: "sheet",
      label: "查看对应贴票单",
      icon: <FileSpreadsheet size={14} />,
      onClick: () => actions.onOpenSheet(row),
    },
    { type: "divider" },
    ...statusItems,
  ];
}
