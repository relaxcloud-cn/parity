import { HStack, VStack } from "@astryxdesign/core/Stack";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Text } from "@astryxdesign/core/Text";
import { ArrowUp, FileText, Loader2, Plus, Square, Upload, X } from "lucide-react";
import { type ClipboardEvent, type RefObject, useEffect, useRef } from "react";
import type { FocusHabitContext } from "../../lib/habitChatApi";
import { UPLOAD_ACCEPT } from "../../lib/uploadApi";
import type { UploadedAttachment } from "../../types/agui";
import { FocusedHabitBar } from "./FocusedHabitBar";

const HABIT_UPLOAD_ACCEPT = `${UPLOAD_ACCEPT},.txt,.md`;

interface Props {
  inputRef: RefObject<HTMLTextAreaElement | null>;
  draft: string;
  hasLlm: boolean;
  sending: boolean;
  uploading: boolean;
  pendingAttachments: UploadedAttachment[];
  visionUnsupported?: boolean;
  llmModel?: string;
  focusedHabit?: FocusHabitContext | null | undefined;
  onChangeDraft: (val: string) => void;
  onAddFiles: (files: File[] | FileList) => void;
  onRemoveAttachment: (path: string) => void;
  onSend: (text: string) => void;
  onStop: () => void;
  onClearFocus?: (() => void) | undefined;
}

function autoResizeTextarea(el: HTMLTextAreaElement | null) {
  if (!el) return;
  el.style.height = "auto";
  el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
}

function extractClipboardFiles(items: DataTransferItemList): File[] {
  const files: File[] = [];
  for (const item of Array.from(items)) {
    if (item.kind === "file") {
      const f = item.getAsFile();
      if (f) files.push(f);
    }
  }
  return files;
}

function buildPlaceholder(hasLlm: boolean, focusedHabit?: FocusHabitContext | null): string {
  if (!hasLlm) return "请先前往「偏好设置」完成智能引擎配置…";
  if (focusedHabit) return `直接说想怎么改「${focusedHabit.label}」，或粘贴/拖入截图…`;
  return "输入报销记忆指令，粘贴截图，或拖入制度文档 / 票据…";
}

function HabitPendingAttachments({
  attachments,
  visionUnsupported,
  llmModel,
  onRemove,
}: {
  attachments: UploadedAttachment[];
  visionUnsupported: boolean;
  llmModel: string;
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
      </VStack>
    </div>
  );
}

export function HabitCoachComposer({
  inputRef,
  draft,
  hasLlm,
  sending,
  uploading,
  pendingAttachments,
  visionUnsupported = false,
  llmModel = "",
  focusedHabit,
  onChangeDraft,
  onAddFiles,
  onRemoveAttachment,
  onSend,
  onStop,
  onClearFocus,
}: Props) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const canSend =
    hasLlm && !uploading && (draft.trim().length > 0 || pendingAttachments.length > 0);

  useEffect(() => {
    if (!draft && inputRef.current) {
      inputRef.current.style.height = "auto";
    }
  }, [draft, inputRef]);

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = extractClipboardFiles(e.clipboardData.items);
    if (files.length > 0) {
      e.preventDefault();
      onAddFiles(files);
    }
  };

  return (
    <div className="px-4 pt-2 pb-3.5">
      {focusedHabit && (
        <FocusedHabitBar
          habit={focusedHabit}
          canQuickRun={hasLlm && !sending}
          onQuickAction={onSend}
          {...(onClearFocus ? { onClear: onClearFocus } : {})}
        />
      )}

      <div className="rounded-2xl border border-border bg-muted/60 transition-colors focus-within:border-accent focus-within:bg-surface">
        <HabitPendingAttachments
          attachments={pendingAttachments}
          visionUnsupported={visionUnsupported}
          llmModel={llmModel}
          onRemove={onRemoveAttachment}
        />

        <div className="px-4 pt-3 pb-1.5">
          <textarea
            ref={inputRef}
            rows={1}
            value={draft}
            disabled={!hasLlm || sending}
            onChange={(e) => {
              onChangeDraft(e.target.value);
              autoResizeTextarea(e.currentTarget);
            }}
            onPaste={handlePaste}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                onSend(draft);
              }
            }}
            placeholder={buildPlaceholder(hasLlm, focusedHabit)}
            className="max-h-[132px] w-full resize-none bg-transparent text-[13px] leading-relaxed text-primary outline-none placeholder:text-secondary disabled:opacity-50"
          />
        </div>

        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept={HABIT_UPLOAD_ACCEPT}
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
              disabled={!hasLlm || sending || uploading}
              onClick={() => fileInputRef.current?.click()}
              title="上传图片、制度文档或参考票据（也支持粘贴或拖入）"
              aria-label="上传图片或文件"
              className="flex h-7 w-7 items-center justify-center rounded-full text-secondary transition-colors hover:bg-muted hover:text-primary disabled:opacity-40"
            >
              {uploading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
            </button>
          </HStack>

          <HStack align="center" gap={1.5}>
            {(sending || llmModel) && (
              <div className="inline-flex items-center gap-1.5 px-1.5 text-[11px] text-secondary">
                {sending && <StatusDot variant="accent" label="运行中" isPulsing />}
                {llmModel && (
                  <span className="hidden max-w-[120px] truncate sm:inline">{llmModel}</span>
                )}
              </div>
            )}
            {sending ? (
              <button
                type="button"
                onClick={onStop}
                title="停止"
                aria-label="停止"
                className="flex h-7 w-7 items-center justify-center rounded-full bg-inverted text-surface transition-opacity hover:opacity-85"
              >
                <Square className="h-2.5 w-2.5 fill-current" />
              </button>
            ) : (
              <button
                type="button"
                disabled={!canSend}
                onClick={() => onSend(draft)}
                title="发送（Enter）"
                aria-label="发送"
                className="flex h-7 w-7 items-center justify-center rounded-full bg-accent-bg text-on-accent transition-opacity hover:opacity-90 disabled:bg-muted disabled:text-disabled"
              >
                <ArrowUp className="h-3.5 w-3.5" />
              </button>
            )}
          </HStack>
        </div>
      </div>
    </div>
  );
}

export function HabitDragOverlay() {
  return (
    <div className="pointer-events-none absolute inset-2 z-20 flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-accent bg-surface/95">
      <Upload className="h-7 w-7 text-accent" />
      <Text size="sm" weight="semibold">
        松开即可上传图片或制度文档
      </Text>
      <Text size="xsm" color="secondary">
        支持多文件上传，图片将自动发送给模型识别
      </Text>
    </div>
  );
}
