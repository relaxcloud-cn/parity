import { Badge } from "@astryxdesign/core/Badge";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Text } from "@astryxdesign/core/Text";
import { ArrowUp, FileText, Loader2, Plus, Square, Upload, X } from "lucide-react";
import {
  type ClipboardEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
} from "react";
import { UPLOAD_ACCEPT } from "../lib/uploadApi";
import type { UploadedAttachment } from "../types/agui";

export function autoResizeTextarea(el: HTMLTextAreaElement | null) {
  if (!el) return;
  el.style.height = "auto";
  el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
}

export function extractClipboardFiles(items: DataTransferItemList): File[] {
  const files: File[] = [];
  for (const item of Array.from(items)) {
    if (item.kind === "file") {
      const f = item.getAsFile();
      if (f) files.push(f);
    }
  }
  return files;
}

export function UsageStatusButton({
  running,
  llmModel,
  usageLabel,
  ctxPct,
  usageTitle,
  onClick,
}: {
  running: boolean;
  llmModel: string;
  usageLabel: string;
  ctxPct: number;
  usageTitle: string;
  onClick: () => void;
}) {
  const badgeVariant = ctxPct >= 85 ? "error" : ctxPct >= 65 ? "warning" : "neutral";
  return (
    <button
      type="button"
      onClick={onClick}
      title={usageTitle}
      className="inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-[11px] text-secondary transition-colors hover:bg-muted hover:text-primary"
    >
      {running && <StatusDot variant="accent" label="运行中" isPulsing />}
      {llmModel && <span className="hidden max-w-[105px] truncate sm:inline">{llmModel}</span>}
      <span className="tabular-nums">{usageLabel}</span>
      {!running && <Badge variant={badgeVariant} label={`${ctxPct}%`} />}
    </button>
  );
}

export function DragUploadOverlay({
  title = "松开即可上传发票 PDF / OFD 或图片",
  subtitle = "支持多文件上传，图片将自动发送给模型识别",
}: {
  title?: string;
  subtitle?: string;
}) {
  return (
    <div className="pointer-events-none absolute inset-2 z-20 flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-accent bg-surface/95">
      <Upload className="h-7 w-7 text-accent" />
      <Text size="sm" weight="semibold">
        {title}
      </Text>
      <Text size="xsm" color="secondary">
        {subtitle}
      </Text>
    </div>
  );
}

function PendingAttachmentsStrip({
  attachments,
  visionUnsupported,
  llmModel,
  extraSlot,
  onRemove,
}: {
  attachments: UploadedAttachment[];
  visionUnsupported: boolean;
  llmModel: string;
  extraSlot?: ReactNode;
  onRemove: (path: string) => void;
}) {
  if (attachments.length === 0) return null;
  const hasImage = attachments.some((a) => a.isImage);
  return (
    <div className="border-b border-border px-3 pt-2.5 pb-2">
      <VStack gap={1.5}>
        {visionUnsupported && hasImage && (
          <div className="rounded-lg border border-warning bg-warning-muted px-2.5 py-1.5">
            <Text size="xsm" color="inherit">
              当前模型{llmModel ? `（${llmModel}）` : ""}
              不支持多模态识图，将自动通过本地 OCR 识别图片文字。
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
                aria-label={`移除 ${att.filename}`}
                className="rounded-full p-0.5 text-secondary hover:bg-surface hover:text-primary"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
        {extraSlot}
      </VStack>
    </div>
  );
}

export interface UnifiedComposerProps {
  inputRef?: RefObject<HTMLTextAreaElement | null>;
  value: string;
  onChange: (val: string) => void;
  placeholder: string;
  accept?: string;
  disabled?: boolean;
  running: boolean;
  uploading: boolean;
  canSend: boolean;
  attachments: UploadedAttachment[];
  visionUnsupported?: boolean;
  llmModel?: string;
  onAddFiles: (files: File[] | FileList) => void;
  onRemoveAttachment: (path: string) => void;
  onSubmit: () => void;
  onStop?: () => void;
  onKeyDown?: (e: KeyboardEvent<HTMLTextAreaElement>) => void;
  onCursorChange?: (pos: number) => void;
  popupSlot?: ReactNode;
  topBarSlot?: ReactNode;
  attachmentExtraSlot?: ReactNode;
  leftToolbarSlot?: ReactNode;
  rightStatusSlot?: ReactNode;
  extraSubmitSlot?: ReactNode;
  showSubmitWhenRunning?: boolean;
  submitTitle?: string;
  submitAriaLabel?: string;
  uploadTitle?: string;
}

export function UnifiedComposer({
  inputRef,
  value,
  onChange,
  placeholder,
  accept = UPLOAD_ACCEPT,
  disabled = false,
  running,
  uploading,
  canSend,
  attachments,
  visionUnsupported = false,
  llmModel = "",
  onAddFiles,
  onRemoveAttachment,
  onSubmit,
  onStop,
  onKeyDown,
  onCursorChange,
  popupSlot,
  topBarSlot,
  attachmentExtraSlot,
  leftToolbarSlot,
  rightStatusSlot,
  extraSubmitSlot,
  showSubmitWhenRunning = false,
  submitTitle = "发送（Enter）",
  submitAriaLabel = "发送",
  uploadTitle = "上传发票 PDF / OFD 或图片",
}: UnifiedComposerProps) {
  const internalRef = useRef<HTMLTextAreaElement | null>(null);
  const textareaRef = inputRef ?? internalRef;
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!value && textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }
  }, [value, textareaRef]);

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = extractClipboardFiles(e.clipboardData.items);
    if (files.length > 0) {
      e.preventDefault();
      onAddFiles(files);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    onKeyDown?.(e);
    if (e.defaultPrevented) return;
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      onSubmit();
    }
  };

  const showSubmitBtn = !running || showSubmitWhenRunning;

  return (
    <div className="px-4 pt-2 pb-3.5">
      <div className="relative">
        {popupSlot}
        <div className="rounded-2xl border border-border bg-muted/60 transition-colors focus-within:border-accent focus-within:bg-surface">
          {topBarSlot}
          <PendingAttachmentsStrip
            attachments={attachments}
            visionUnsupported={visionUnsupported}
            llmModel={llmModel}
            extraSlot={attachmentExtraSlot}
            onRemove={onRemoveAttachment}
          />

          <div className="px-4 pt-3 pb-1.5">
            <textarea
              ref={textareaRef}
              rows={1}
              value={value}
              disabled={disabled}
              onChange={(e) => {
                onChange(e.target.value);
                onCursorChange?.(e.currentTarget.selectionStart ?? e.target.value.length);
                autoResizeTextarea(e.currentTarget);
              }}
              onClick={(e) => onCursorChange?.(e.currentTarget.selectionStart ?? value.length)}
              onKeyUp={(e) => onCursorChange?.(e.currentTarget.selectionStart ?? value.length)}
              onKeyDown={handleKeyDown}
              onPaste={handlePaste}
              placeholder={placeholder}
              className="max-h-[132px] w-full resize-none bg-transparent text-[13px] leading-relaxed text-primary outline-none placeholder:text-secondary disabled:opacity-50"
            />
          </div>

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={accept}
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                onAddFiles(e.target.files);
                e.target.value = "";
              }
            }}
            className="hidden"
          />

          <div className="flex items-center justify-between gap-2 px-2.5 pb-2">
            <HStack align="center" gap={1}>
              <button
                type="button"
                disabled={disabled || uploading}
                onClick={() => fileInputRef.current?.click()}
                title={uploadTitle}
                aria-label={uploadTitle}
                className="flex h-7 w-7 items-center justify-center rounded-full text-secondary transition-colors hover:bg-muted hover:text-primary disabled:opacity-40"
              >
                {uploading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
                ) : (
                  <Plus className="h-4 w-4" />
                )}
              </button>
              {leftToolbarSlot}
            </HStack>

            <HStack align="center" gap={1.5}>
              {rightStatusSlot ??
                ((running || llmModel) && (
                  <div className="inline-flex items-center gap-1.5 px-1.5 text-[11px] text-secondary">
                    {running && <StatusDot variant="accent" label="运行中" isPulsing />}
                    {llmModel && (
                      <span className="hidden max-w-[120px] truncate sm:inline">{llmModel}</span>
                    )}
                  </div>
                ))}
              {extraSubmitSlot}
              {showSubmitBtn && (
                <button
                  type="button"
                  disabled={!canSend || uploading}
                  onClick={onSubmit}
                  title={submitTitle}
                  aria-label={submitAriaLabel}
                  className="flex h-7 w-7 items-center justify-center rounded-full bg-accent-bg text-on-accent transition-opacity hover:opacity-90 disabled:bg-muted disabled:text-disabled"
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
              )}
              {running && onStop && (
                <button
                  type="button"
                  onClick={onStop}
                  title="停止"
                  aria-label="停止"
                  className="flex h-7 w-7 items-center justify-center rounded-full bg-inverted text-surface transition-opacity hover:opacity-85"
                >
                  <Square className="h-2.5 w-2.5 fill-current" />
                </button>
              )}
            </HStack>
          </div>
        </div>
      </div>
    </div>
  );
}
