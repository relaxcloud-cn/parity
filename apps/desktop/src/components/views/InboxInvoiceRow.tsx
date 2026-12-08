import { Badge } from "@astryxdesign/core/Badge";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { ContextMenu, type ContextMenuOption } from "@astryxdesign/core/ContextMenu";
import { ArrowRightCircle, Check, ExternalLink, Eye, Trash2 } from "lucide-react";
import { openCloudInvoiceDownload } from "../../lib/cloudDownload";
import type { InvoiceCategory, InvoiceRow } from "../../types/agui";

const CATEGORY_LABEL: Record<InvoiceCategory, string> = {
  daily: "日常",
  travel: "差旅",
  entertainment: "招待",
  needs_review: "待归类",
};

interface Props {
  row: InvoiceRow;
  checked: boolean;
  canImportCurrent: boolean;
  onToggleSelect: (id: string) => void;
  onPreview: (id: string) => void;
  onImportCurrent: (id: string) => void;
  onMarkReady: (id: string) => void;
  onDelete: (id: string) => void;
}

export function InboxInvoiceRow({
  row,
  checked,
  canImportCurrent,
  onToggleSelect,
  onPreview,
  onImportCurrent,
  onMarkReady,
  onDelete,
}: Props) {
  const needsCloudDownload =
    Boolean(row.sourceUrl) && (row.amountYuan === "0.00" || row.hasOriginalFile === false);
  const menuItems: ContextMenuOption[] = [
    {
      id: "preview",
      label: "预览原件与附件",
      icon: <Eye size={14} />,
      onClick: () => onPreview(row.id),
    },
  ];
  if (needsCloudDownload) {
    menuItems.push({
      id: "open-download",
      label: "打开开票 / 下载窗口",
      icon: <ExternalLink size={14} />,
      onClick: () => void openCloudInvoiceDownload(row.sourceUrl ?? "", row.id, row.vendor),
    });
  }
  if (canImportCurrent) {
    menuItems.push({
      id: "import-current",
      label: "导入当前报销批次",
      icon: <ArrowRightCircle size={14} />,
      onClick: () => onImportCurrent(row.id),
    });
  }
  if (row.status !== "confirmed") {
    menuItems.push({
      id: "mark-ready",
      label: "标记为已就绪",
      icon: <Check size={14} />,
      onClick: () => onMarkReady(row.id),
    });
  }
  menuItems.push({ type: "divider" });
  menuItems.push({
    id: "delete",
    label: "从票夹删除",
    icon: <Trash2 size={14} />,
    variant: "destructive",
    onClick: () => onDelete(row.id),
  });

  return (
    <ContextMenu items={menuItems} size="sm" menuWidth={196} label={`${row.vendor} 票夹操作`}>
      <div
        className={`flex items-start gap-2.5 rounded-xl border p-3 transition-colors ${
          checked ? "border-accent bg-accent-muted/40" : "border-border bg-card hover:bg-muted/50"
        }`}
      >
        <div className="pt-0.5">
          <CheckboxInput
            label={`选择 ${row.vendor}`}
            isLabelHidden
            size="sm"
            value={checked}
            onChange={() => onToggleSelect(row.id)}
          />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-[13px] font-semibold text-primary">{row.vendor}</span>
            <span className="tabular-nums shrink-0 text-[13px] font-semibold text-primary">
              ¥{row.amountYuan}
            </span>
          </div>
          <div className="mt-0.5 truncate text-[12px] text-secondary">{row.description}</div>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-secondary">
            <span className="tabular-nums">{row.serviceDate}</span>
            <span>· {CATEGORY_LABEL[row.category]}</span>
            {row.projectName && <span>· {row.projectName}</span>}
            {row.hasItinerary && <Badge variant="success" label="含行程单" />}
            {(row.extraAttachmentCount ?? 0) > 0 && (
              <Badge variant="info" label={`+${row.extraAttachmentCount} 附件`} />
            )}
            {row.status === "duplicate_suspected" && <Badge variant="warning" label="疑似重复" />}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {needsCloudDownload && (
            <button
              type="button"
              title="打开开票 / 下载窗口（桌面端自动接管下载）"
              onClick={() => void openCloudInvoiceDownload(row.sourceUrl ?? "", row.id, row.vendor)}
              className="cursor-pointer rounded-md p-1.5 text-accent transition-colors hover:bg-accent-muted"
            >
              <ExternalLink className="h-4 w-4" />
            </button>
          )}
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
    </ContextMenu>
  );
}
