import { Activity, ArrowUp, FileText, Loader2, Paperclip, Square, X } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import {
  type SlashCommand,
  type SlashLocalAction,
  filterSlashCommands,
  resolveSlashCommand,
} from "../lib/slashCommands";
import { UPLOAD_ACCEPT } from "../lib/uploadApi";
import type { UploadedAttachment } from "../types/agui";
import { SlashCommandMenu } from "./SlashCommandMenu";

interface ChatComposerProps {
  running: boolean;
  uploading: boolean;
  pendingAttachments: UploadedAttachment[];
  visionUnsupported?: boolean;
  llmModel?: string;
  sessionUsage: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
  liveTurnTokens: number;
  onAddFiles: (files: File[] | FileList) => Promise<void>;
  onRemoveAttachment: (path: string) => void;
  onClearAttachments: () => void;
  onSubmitPrompt: (prompt: string, attachments?: UploadedAttachment[]) => Promise<void>;
  onSteer: (message: string) => Promise<void>;
  onAbort: () => Promise<void>;
  onLocalAction: (action: SlashLocalAction) => void;
  onOpenUsage: () => void;
}

function PendingAttachmentsBar({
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
    <div className="mb-2 space-y-1.5 px-1">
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
    </div>
  );
}

function ComposerStatusBar({
  running,
  sessionUsage,
  liveTurnTokens,
  onOpenUsage,
}: {
  running: boolean;
  sessionUsage: ChatComposerProps["sessionUsage"];
  liveTurnTokens: number;
  onOpenUsage: () => void;
}) {
  return (
    <div className="mb-1.5 flex items-center justify-between px-1 text-[11px] text-[#86868b]">
      <span className="inline-flex items-center gap-1.5">
        {running ? (
          <>
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#0071e3]" />
            <span className="text-[#0071e3]">实时运行中</span>
          </>
        ) : (
          <span>核验就绪 · 输入 / 呼出快捷命令</span>
        )}
      </span>
      <button
        type="button"
        onClick={onOpenUsage}
        title={`输入 ${sessionUsage.prompt_tokens.toLocaleString()} · 输出 ${sessionUsage.completion_tokens.toLocaleString()} · 合计 ${sessionUsage.total_tokens.toLocaleString()} tokens`}
        className="apple-ease apple-num inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 hover:bg-black/[0.04] hover:text-[#1d1d1f]"
      >
        <Activity className="h-3 w-3 text-[#86868b]" />
        {running && liveTurnTokens > 0 ? (
          <span>本次 ~{liveTurnTokens.toLocaleString()} tokens</span>
        ) : (
          <span>
            本批次{" "}
            {sessionUsage.total_tokens >= 1000
              ? `${(sessionUsage.total_tokens / 1000).toFixed(1)}k`
              : sessionUsage.total_tokens}{" "}
            tokens
          </span>
        )}
      </button>
    </div>
  );
}

export function ChatComposer({
  running,
  uploading,
  pendingAttachments,
  visionUnsupported = false,
  llmModel = "",
  sessionUsage,
  liveTurnTokens,
  onAddFiles,
  onRemoveAttachment,
  onClearAttachments,
  onSubmitPrompt,
  onSteer,
  onAbort,
  onLocalAction,
  onOpenUsage,
}: ChatComposerProps) {
  const [input, setInput] = useState("");
  const [menuDismissed, setMenuDismissed] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const matchedCommands = useMemo(() => filterSlashCommands(input), [input]);
  const showMenu = !menuDismissed && matchedCommands.length > 0;
  const safeIndex = matchedCommands.length > 0 ? selectedIndex % matchedCommands.length : 0;
  const canSend = input.trim().length > 0 || pendingAttachments.length > 0;

  const executeCommand = async (cmd: SlashCommand) => {
    setInput("");
    setMenuDismissed(false);
    setSelectedIndex(0);
    if (cmd.kind === "action" && cmd.action) {
      onLocalAction(cmd.action);
      return;
    }
    if (cmd.buildPrompt && !running) {
      await onSubmitPrompt(cmd.buildPrompt(""));
    }
  };

  const tryRunSlash = async (text: string): Promise<boolean> => {
    if (!text || pendingAttachments.length > 0) return false;
    const resolved = resolveSlashCommand(text);
    if (!resolved) return false;
    setInput("");
    setMenuDismissed(false);
    setSelectedIndex(0);
    if (resolved.kind === "action") {
      onLocalAction(resolved.action);
    } else if (!running) {
      await onSubmitPrompt(resolved.prompt);
    }
    return true;
  };

  const submit = async () => {
    const text = input.trim();
    if (!text && pendingAttachments.length === 0) return;
    if (await tryRunSlash(text)) return;

    if (running) {
      if (!text) return;
      setInput("");
      setMenuDismissed(false);
      await onSteer(text);
      return;
    }
    const attachmentsToSend = [...pendingAttachments];
    setInput("");
    setMenuDismissed(false);
    onClearAttachments();
    await onSubmitPrompt(text, attachmentsToSend);
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const items = Array.from(e.clipboardData?.items ?? []);
    const pastedFiles = items
      .filter((it) => it.kind === "file")
      .map((it) => it.getAsFile())
      .filter((f): f is File => f !== null);
    if (pastedFiles.length > 0) {
      e.preventDefault();
      void onAddFiles(pastedFiles);
    }
  };

  const handleMenuKey = (key: string): boolean => {
    const picked = matchedCommands[safeIndex];
    if (key === "ArrowDown") {
      setSelectedIndex((prev) => (prev + 1) % matchedCommands.length);
      return true;
    }
    if (key === "ArrowUp") {
      setSelectedIndex((prev) => (prev - 1 + matchedCommands.length) % matchedCommands.length);
      return true;
    }
    if (key === "Escape") {
      setMenuDismissed(true);
      return true;
    }
    if (key === "Tab" && picked) {
      setInput(picked.argHint ? `${picked.command} ` : picked.command);
      setMenuDismissed(true);
      return true;
    }
    if (key === "Enter" && picked) {
      void executeCommand(picked);
      return true;
    }
    return false;
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (showMenu && handleMenuKey(e.key)) {
      e.preventDefault();
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      void submit();
    }
  };

  return (
    <div className="border-t border-black/[0.05] bg-white/90 px-4 py-2.5">
      <ComposerStatusBar
        running={running}
        sessionUsage={sessionUsage}
        liveTurnTokens={liveTurnTokens}
        onOpenUsage={onOpenUsage}
      />

      <PendingAttachmentsBar
        attachments={pendingAttachments}
        visionUnsupported={visionUnsupported}
        llmModel={llmModel}
        onRemove={onRemoveAttachment}
      />

      <div className="relative">
        {showMenu && (
          <SlashCommandMenu
            commands={matchedCommands}
            selectedIndex={safeIndex}
            onHover={setSelectedIndex}
            onSelect={(cmd) => {
              void executeCommand(cmd);
              inputRef.current?.focus();
            }}
          />
        )}
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept={UPLOAD_ACCEPT}
          onChange={(e) => {
            if (e.target.files) void onAddFiles(e.target.files);
            e.target.value = "";
          }}
          className="hidden"
        />
        <div className="apple-ease flex items-center gap-2 rounded-full border border-black/[0.09] bg-[#f5f5f7]/80 py-1.5 pr-1.5 pl-2 focus-within:border-[#0071e3]/50 focus-within:bg-white focus-within:shadow-[0_0_0_3px_rgba(0,113,227,0.12)]">
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            title="上传发票 PDF / OFD 或图片收据（也支持拖拽或粘贴截图）"
            className="apple-ease flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#6e6e73] hover:bg-black/[0.06] hover:text-[#1d1d1f] active:scale-[0.94] disabled:opacity-40"
          >
            {uploading ? (
              <Loader2 className="h-4 w-4 animate-spin text-[#0071e3]" />
            ) : (
              <Paperclip className="h-4 w-4" />
            )}
          </button>
          <input
            ref={inputRef}
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              setMenuDismissed(false);
              setSelectedIndex(0);
            }}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            placeholder={
              running
                ? "运行中可直接输入插话纠偏，按回车立即转向…"
                : "输入指令、/ 快捷命令，或粘贴/拖拽发票与图片…"
            }
            className="flex-1 bg-transparent text-[12.5px] text-[#1d1d1f] outline-none placeholder:text-[#86868b]"
          />
          {running && (
            <button
              type="button"
              onClick={() => void onAbort()}
              title="安全停止当前核验任务"
              className="apple-ease inline-flex h-8 items-center gap-1 rounded-full bg-[#1d1d1f] px-3 text-[11.5px] font-medium text-white hover:bg-[#d70015] active:scale-[0.95]"
            >
              <Square className="h-3 w-3 fill-current" />
              停止
            </button>
          )}
          {(!running || input.trim().length > 0) && (
            <button
              type="button"
              disabled={!canSend || uploading}
              onClick={() => void submit()}
              title={running ? "发送中途插话纠偏" : "发送指令"}
              className="apple-ease flex h-8 w-8 items-center justify-center rounded-full bg-[#0071e3] text-white hover:bg-[#0077ed] active:scale-[0.94] disabled:opacity-35"
            >
              <ArrowUp className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
