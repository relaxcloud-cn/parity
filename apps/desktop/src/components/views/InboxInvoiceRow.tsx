import { Badge } from "@astryxdesign/core/Badge";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { ContextMenu, type ContextMenuOption } from "@astryxdesign/core/ContextMenu";
import {
  ArrowRightCircle,
  Ban,
  ExternalLink,
  Eye,
  FileText,
  Pencil,
  PlusCircle,
  Receipt,
  Repeat2,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { openCloudInvoiceDownload } from "../../lib/cloudDownload";
import type { InvoiceCategory, InvoiceRole, InvoiceRow, InvoiceStatus } from "../../types/agui";
import { type InboxRowEditPatch, InboxRowInlineEditor } from "./InboxRowInlineEditor";

export type { InboxRowEditPatch };

const CATEGORY_LABEL: Record<InvoiceCategory, string> = {
  daily: "日常",
  travel: "差旅",
  entertainment: "招待",
  needs_review: "待归类",
};

interface Props {
  row: InvoiceRow;
  checked: boolean;
  isNew?: boolean;
  activeBatchTitle: string | null;
  onToggleSelect: (id: string) => void;
  onPreview: (id: string) => void;
  onImportToBatch: (id: string) => void;
  onCreateBatchWithSingle: (id: string) => void;
  onChangeRole: (id: string, role: InvoiceRole) => void;
  onChangeStatus: (id: string, status: InvoiceStatus) => void;
  onSaveEdit: (patch: InboxRowEditPatch) => Promise<void>;
  onDelete: (id: string) => void;
}

export function isInboxDuplicate(row: InvoiceRow): boolean {
  return row.status === "duplicate_suspected" || row.status === "skipped_duplicate";
}

function shortTitle(title: string): string {
  return title.length > 14 ? `${title.slice(0, 14)}…` : title;
}

function buildInboxRowMenuItems(params: {
  row: InvoiceRow;
  isDup: boolean;
  needsCloudDownload: boolean;
  activeBatchTitle: string | null;
  onToggleEdit: () => void;
  onPreview: (id: string) => void;
  onImportToBatch: (id: string) => void;
  onCreateBatchWithSingle: (id: string) => void;
  onChangeRole: (id: string, role: InvoiceRole) => void;
  onChangeStatus: (id: string, status: InvoiceStatus) => void;
  onDelete: (id: string) => void;
}): ContextMenuOption[] {
  const { row, isDup, needsCloudDownload, activeBatchTitle } = params;
  const items: ContextMenuOption[] = [
    {
      id: "preview",
      label: "预览原件与附件",
      icon: <Eye size={14} />,
      onClick: () => params.onPreview(row.id),
    },
    { id: "edit", label: "编辑信息", icon: <Pencil size={14} />, onClick: params.onToggleEdit },
  ];
  if (needsCloudDownload) {
    items.push({
      id: "open-download",
      label: "打开云端开票下载",
      icon: <ExternalLink size={14} />,
      onClick: () => void openCloudInvoiceDownload(row.sourceUrl ?? "", row.id, row.vendor),
    });
  }

  items.push({ type: "divider" });
  if (activeBatchTitle) {
    items.push({
      id: "import-batch",
      label: `移入「${shortTitle(activeBatchTitle)}」`,
      icon: <ArrowRightCircle size={14} />,
      onClick: () => params.onImportToBatch(row.id),
    });
  }
  items.push({
    id: "new-batch-single",
    label: "仅此票新建报销批次",
    icon: <PlusCircle size={14} />,
    onClick: () => params.onCreateBatchWithSingle(row.id),
  });

  items.push({ type: "divider" });
  const role: InvoiceRole = row.role ?? "normal";
  if (isDup) {
    items.push({
      id: "restore-dup",
      label: "恢复报销（取消重复）",
      icon: <RotateCcw size={14} />,
      onClick: () => params.onChangeStatus(row.id, "confirmed"),
    });
  } else {
    if (role !== "normal") {
      items.push({
        id: "role-normal",
        label: "归为正常发票",
        icon: <FileText size={14} />,
        onClick: () => params.onChangeRole(row.id, "normal"),
      });
    }
    if (role !== "substitute") {
      items.push({
        id: "role-substitute",
        label: "归为替票",
        icon: <Repeat2 size={14} />,
        onClick: () => params.onChangeRole(row.id, "substitute"),
      });
    }
    if (role !== "uninvoiced_expense") {
      items.push({
        id: "role-uninvoiced",
        label: "归为待补票",
        icon: <Receipt size={14} />,
        onClick: () => params.onChangeRole(row.id, "uninvoiced_expense"),
      });
    }
    items.push({
      id: "mark-duplicate",
      label: "标记为已重复",
      icon: <Ban size={14} />,
      onClick: () => params.onChangeStatus(row.id, "skipped_duplicate"),
    });
  }

  items.push({ type: "divider" });
  items.push({
    id: "delete",
    label: "从票夹移出",
    icon: <Trash2 size={14} />,
    variant: "destructive",
    onClick: () => params.onDelete(row.id),
  });
  return items;
}

function InboxRowMeta({ row, isNew, isDup }: { row: InvoiceRow; isNew: boolean; isDup: boolean }) {
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-secondary">
      <span className="tabular-nums">{row.serviceDate}</span>
      <span>· {CATEGORY_LABEL[row.category]}</span>
      {row.projectName && <span>· {row.projectName}</span>}
      {isNew && <Badge variant="info" label="新入夹" />}
      {row.hasItinerary && <Badge variant="success" label="含行程单" />}
      {(row.extraAttachmentCount ?? 0) > 0 && (
        <Badge variant="info" label={`+${row.extraAttachmentCount} 附件`} />
      )}
      {isDup && <Badge variant="neutral" label="已重复" />}
    </div>
  );
}

export function InboxInvoiceRow({
  row,
  checked,
  isNew = false,
  activeBatchTitle,
  onToggleSelect,
  onPreview,
  onImportToBatch,
  onCreateBatchWithSingle,
  onChangeRole,
  onChangeStatus,
  onSaveEdit,
  onDelete,
}: Props) {
  const [editing, setEditing] = useState(false);
  const isDup = isInboxDuplicate(row);
  const needsCloudDownload =
    Boolean(row.sourceUrl) && (row.amountYuan === "0.00" || row.hasOriginalFile === false);
  const menuItems = buildInboxRowMenuItems({
    row,
    isDup,
    needsCloudDownload,
    activeBatchTitle,
    onToggleEdit: () => setEditing((v) => !v),
    onPreview,
    onImportToBatch,
    onCreateBatchWithSingle,
    onChangeRole,
    onChangeStatus,
    onDelete,
  });

  const subtitle =
    row.expenseType && !row.description.startsWith(row.expenseType)
      ? `${row.expenseType} · ${row.description}`
      : row.description;

  return (
    <ContextMenu items={menuItems} size="sm" menuWidth={224} label={`${row.vendor} 票夹操作`}>
      <div
        className={`group rounded-xl border p-3 transition-colors ${
          isDup
            ? "border-border/70 bg-muted/30 opacity-80 hover:opacity-100"
            : checked
              ? "border-accent bg-accent-muted/40"
              : "border-border bg-card hover:bg-muted/50"
        }`}
      >
        <div className="flex items-start gap-2.5">
          {!isDup && (
            <div className="pt-0.5">
              <CheckboxInput
                label={`选择 ${row.vendor}`}
                isLabelHidden
                size="sm"
                value={checked}
                onChange={() => onToggleSelect(row.id)}
              />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-[13px] font-semibold text-primary">{row.vendor}</span>
              <span className="tabular-nums shrink-0 text-[13px] font-semibold text-primary">
                ¥{row.amountYuan}
              </span>
            </div>
            <div className="mt-0.5 truncate text-[12px] text-secondary">{subtitle}</div>
            <InboxRowMeta row={row} isNew={isNew} isDup={isDup} />
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            {needsCloudDownload && (
              <button
                type="button"
                title="打开云端开票下载"
                onClick={() =>
                  void openCloudInvoiceDownload(row.sourceUrl ?? "", row.id, row.vendor)
                }
                className="cursor-pointer rounded-md p-1.5 text-accent transition-colors hover:bg-accent-muted"
              >
                <ExternalLink className="h-4 w-4" />
              </button>
            )}
            <div
              className={`flex items-center gap-0.5 transition-opacity ${
                editing ? "opacity-100" : "opacity-0 group-hover:opacity-100"
              }`}
            >
              <button
                type="button"
                title="编辑信息"
                onClick={() => setEditing((v) => !v)}
                className={`cursor-pointer rounded-md p-1.5 transition-colors ${
                  editing
                    ? "bg-accent-muted text-accent"
                    : "text-secondary hover:bg-muted hover:text-primary"
                }`}
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                title="预览原件与附件"
                onClick={() => onPreview(row.id)}
                className="cursor-pointer rounded-md p-1.5 text-secondary transition-colors hover:bg-muted hover:text-primary"
              >
                <Eye className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        {editing && (
          <InboxRowInlineEditor row={row} onSave={onSaveEdit} onCancel={() => setEditing(false)} />
        )}
      </div>
    </ContextMenu>
  );
}
