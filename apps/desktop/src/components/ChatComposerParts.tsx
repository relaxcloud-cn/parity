import { ArrowUp, FileText, Loader2, Plus, Slash, Square, X } from "lucide-react";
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
  if (attachments.length === 0) return null;
  const hasImage = attachments.some((a) => a.isImage);
  return (
    <div className="space-y-1.5 border-b border-black/[0.05] px-3.5 pt-2.5 pb-2">
      {visionUnsupported && hasImage && (
        <div className="rounded-xl border border-[#ff9500]/30 bg-[#ff9500]/[0.08] px-3 py-1.5 text-[11px] text-[#9a4b00]">
          当前模型{llmModel ? `（${llmModel}）` : ""}
          不支持多模态识图，图片不会直传模型；建议在「偏好设置」切换支持视觉的模型，或改传 PDF/OFD
          原件。
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {attachments.map((att) => (
          <div
            key={att.path}
            className="group relative inline-flex items-center gap-2 rounded-xl border border-black/[0.08] bg-[#f5f5f7] px-2.5 py-1.5 text-[11.5px] text-[#1d1d1f]"
          >
            {att.isImage ? (
              <img src={att.url} alt={att.filename} className="h-8 w-8 rounded-lg object-cover" />
            ) : (
              <FileText className="h-4 w-4 text-[#0071e3]" />
            )}
            <span className="max-w-[140px] truncate font-medium">{att.filename}</span>
            <button
              type="button"
              onClick={() => onRemove(att.path)}
              title="移除附件"
              className="rounded-full p-0.5 text-[#86868b] hover:bg-black/[0.08] hover:text-[#1d1d1f]"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        ))}
      </div>
      <label className="inline-flex cursor-pointer items-center gap-1.5 pt-0.5 text-[11px] text-[#6e6e73] hover:text-[#1d1d1f]">
        <input
          type="checkbox"
          checked={markAsSubstitute}
          onChange={(e) => onToggleSubstitute(e.target.checked)}
          className="h-3.5 w-3.5 accent-[#5856d6]"
        />
        <span>作为替票导入（仅用于冲抵无票支出，不混入正常报销票）</span>
      </label>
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
  onSubmit: () => void;
}) {
  const ringColor = contextPct >= 85 ? "#ff3b30" : contextPct >= 65 ? "#ff9500" : "#0071e3";
  const ringCircumference = 2 * Math.PI * 5;
  const ringOffset = ringCircumference * (1 - Math.min(100, Math.max(0, contextPct)) / 100);

  return (
    <div className="flex items-center justify-between gap-2 px-2.5 pb-2.5">
      <div className="flex items-center gap-1">
        <button
          type="button"
          disabled={uploading}
          onClick={onPickFile}
          title="上传发票 PDF / OFD 或图片收据"
          className="apple-ease flex h-8 w-8 items-center justify-center rounded-full text-[#424245] hover:bg-black/[0.06] hover:text-[#1d1d1f] active:scale-[0.94] disabled:opacity-45"
        >
          {uploading ? (
            <Loader2 className="h-4 w-4 animate-spin text-[#0071e3]" />
          ) : (
            <Plus className="h-4 w-4" />
          )}
        </button>
        <button
          type="button"
          onClick={onToggleSlash}
          title="快捷核验指令与标准流程"
          className="apple-ease inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[11.5px] font-medium text-[#424245] hover:bg-black/[0.06] hover:text-[#1d1d1f]"
        >
          <Slash className="h-3.5 w-3.5 text-[#86868b]" />
          <span>快捷指令</span>
        </button>
      </div>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={onOpenUsage}
          title={usageTitle}
          className="apple-ease apple-num inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[11px] font-medium text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f]"
        >
          {running ? (
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#0071e3]" />
          ) : (
            <svg
              width="14"
              height="14"
              viewBox="0 0 14 14"
              className="shrink-0 -rotate-90"
              aria-hidden="true"
            >
              <circle cx="7" cy="7" r="5" fill="none" stroke="rgba(0,0,0,0.1)" strokeWidth="1.8" />
              <circle
                cx="7"
                cy="7"
                r="5"
                fill="none"
                stroke={ringColor}
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeDasharray={ringCircumference}
                strokeDashoffset={ringOffset}
              />
            </svg>
          )}
          {llmModel && <span className="hidden max-w-[105px] truncate sm:inline">{llmModel}</span>}
          <span className="text-black/20">·</span>
          <span>{usageLabel}</span>
          {!running && (
            <span
              className={`rounded-full px-1.5 py-0.2 text-[10px] font-semibold ${
                contextPct >= 85
                  ? "bg-[#ff3b30]/12 text-[#d70015]"
                  : contextPct >= 65
                    ? "bg-[#ff9500]/12 text-[#b25000]"
                    : "bg-black/[0.05] text-[#6e6e73]"
              }`}
            >
              {contextPct}%
            </span>
          )}
        </button>

        {running && (
          <button
            type="button"
            onClick={onAbort}
            title="安全停止当前核验任务"
            className="apple-ease flex h-8 w-8 items-center justify-center rounded-full bg-[#1d1d1f] text-white hover:bg-[#d70015] active:scale-[0.94]"
          >
            <Square className="h-3 w-3 fill-current" />
          </button>
        )}
        {(!running || hasText) && (
          <button
            type="button"
            disabled={!canSend || uploading}
            onClick={onSubmit}
            title={running ? "发送中途插话纠偏" : "发送（Enter）"}
            className="apple-ease flex h-8 w-8 items-center justify-center rounded-full bg-[#0071e3] text-white hover:bg-[#0077ed] active:scale-[0.94] disabled:bg-black/[0.08] disabled:text-[#86868b]"
          >
            <ArrowUp className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );
}
