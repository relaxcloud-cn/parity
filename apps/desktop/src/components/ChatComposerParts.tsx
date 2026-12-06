import { Badge } from "@astryxdesign/core/Badge";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Text } from "@astryxdesign/core/Text";
import { ArrowUp, FileText, ListPlus, Loader2, Plus, Slash, Square, X } from "lucide-react";
import { useWorkbenchStore } from "../lib/useWorkbenchStore";
import type { UploadedAttachment } from "../types/agui";

export function PendingAttachmentsBar({
  attachments,
  visionUnsupported,
  llmModel,
  markAsSubstitute,
  onToggleSubstitute,
  onRemove,
}: {
  attachments: UploadedAttachment[];
  visionUnsupported: boolean;
  llmModel: string;
  markAsSubstitute: boolean;
  onToggleSubstitute: (v: boolean) => void;
  onRemove: (path: string) => void;
}) {
  const enableSubstitute = useWorkbenchStore(
    (s) => s.config?.workflow?.enableSubstituteInvoices ?? true,
  );
  if (attachments.length === 0) return null;
  const hasImage = attachments.some((a) => a.isImage);
  return (
    <div className="border-b border-border px-3 pt-2.5 pb-2">
      <VStack gap={1.5}>
        {visionUnsupported && hasImage && (
          <div className="rounded-lg border border-warning bg-warning-muted px-2.5 py-1.5">
            <Text size="xsm" color="inherit">
              当前模型{llmModel ? `（${llmModel}）` : ""}
              不支持多模态识图，图片不会直传模型；建议在「偏好设置」切换支持视觉的模型，或改传
              PDF/OFD 原件。
            </Text>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          {attachments.map((att) => (
            <div
              key={att.path}
              className="inline-flex items-center gap-2 rounded-xl border border-border bg-muted px-2.5 py-1.5 text-xs text-primary"
            >
              {att.isImage ? (
                <img src={att.url} alt={att.filename} className="h-7 w-7 rounded-md object-cover" />
              ) : (
                <FileText className="h-4 w-4 text-accent" />
              )}
              <span className="max-w-[140px] truncate font-medium">{att.filename}</span>
              <button
                type="button"
                onClick={() => onRemove(att.path)}
                title="移除附件"
                className="rounded-full p-0.5 text-secondary hover:bg-surface hover:text-primary"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
        {enableSubstitute && (
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-secondary hover:text-primary">
            <input
              type="checkbox"
              checked={markAsSubstitute}
              onChange={(e) => onToggleSubstitute(e.target.checked)}
              className="h-3.5 w-3.5"
            />
            <span>作为替票导入（仅用于冲抵无票支出，不混入正常报销票）</span>
          </label>
        )}
      </VStack>
    </div>
  );
}

export function ComposerToolbar({
  running,
  uploading,
  canSend,
  hasText,
  llmModel,
  usageLabel,
  contextPct,
  usageTitle,
  onPickFile,
  onToggleSlash,
  onOpenUsage,
  onAbort,
  onFollowUp,
  onSubmit,
}: {
  running: boolean;
  uploading: boolean;
  canSend: boolean;
  hasText: boolean;
  llmModel: string;
  usageLabel: string;
  contextPct: number;
  usageTitle: string;
  onPickFile: () => void;
  onToggleSlash: () => void;
  onOpenUsage: () => void;
  onAbort: () => void;
  onFollowUp: () => void;
  onSubmit: () => void;
}) {
  const badgeVariant = contextPct >= 85 ? "error" : contextPct >= 65 ? "warning" : "neutral";

  return (
    <div className="flex items-center justify-between gap-2 px-2.5 pb-2">
      <HStack align="center" gap={1}>
        <button
          type="button"
          disabled={uploading}
          onClick={onPickFile}
          title="上传发票 PDF / OFD 或图片收据"
          aria-label="上传发票"
          className="flex h-7 w-7 items-center justify-center rounded-full text-secondary transition-colors hover:bg-muted hover:text-primary disabled:opacity-40"
        >
          {uploading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
          ) : (
            <Plus className="h-4 w-4" />
          )}
        </button>
        <button
          type="button"
          onClick={onToggleSlash}
          title="系统快捷操作（/新建、/精简、/导出）"
          className="inline-flex h-7 items-center gap-1 rounded-full px-2 text-xs text-secondary transition-colors hover:bg-muted hover:text-primary"
        >
          <Slash className="h-3 w-3" />
          <span>快捷操作</span>
        </button>
      </HStack>

      <HStack align="center" gap={1.5}>
        <button
          type="button"
          onClick={onOpenUsage}
          title={usageTitle}
          className="inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-[11px] text-secondary transition-colors hover:bg-muted hover:text-primary"
        >
          {running && <StatusDot variant="accent" label="运行中" isPulsing />}
          {llmModel && <span className="hidden max-w-[105px] truncate sm:inline">{llmModel}</span>}
          <span className="tabular-nums">{usageLabel}</span>
          {!running && <Badge variant={badgeVariant} label={`${contextPct}%`} />}
        </button>

        {running && hasText && (
          <button
            type="button"
            disabled={uploading}
            onClick={onFollowUp}
            title="追加到本轮完成后执行（Alt+Enter）"
            aria-label="追加指令"
            className="flex h-7 w-7 items-center justify-center rounded-full border border-border bg-card text-secondary transition-colors hover:bg-muted hover:text-primary disabled:opacity-40"
          >
            <ListPlus className="h-3.5 w-3.5" />
          </button>
        )}
        {(!running || hasText) && (
          <button
            type="button"
            disabled={!canSend || uploading}
            onClick={onSubmit}
            title={running ? "立即插话纠偏（Enter）" : "发送（Enter）"}
            aria-label={running ? "插话纠偏" : "发送"}
            className="flex h-7 w-7 items-center justify-center rounded-full bg-accent-bg text-on-accent transition-opacity hover:opacity-90 disabled:bg-muted disabled:text-disabled"
          >
            <ArrowUp className="h-3.5 w-3.5" />
          </button>
        )}
        {running && (
          <button
            type="button"
            onClick={onAbort}
            title="停止"
            aria-label="停止"
            className="flex h-7 w-7 items-center justify-center rounded-full bg-inverted text-surface transition-opacity hover:opacity-85"
          >
            <Square className="h-2.5 w-2.5 fill-current" />
          </button>
        )}
      </HStack>
    </div>
  );
}
