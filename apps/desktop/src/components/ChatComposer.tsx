import { useMemo, useRef, useState } from "react";
import {
  type SlashCommand,
  type SlashLocalAction,
  filterSlashCommands,
  resolveSlashCommand,
} from "../lib/slashCommands";
import { UPLOAD_ACCEPT } from "../lib/uploadApi";
import type { UploadedAttachment } from "../types/agui";
import { ComposerToolbar, PendingAttachmentsBar } from "./ChatComposerParts";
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
  contextTokens: number;
  contextWindowTokens: number;
  onAddFiles: (files: File[] | FileList) => Promise<void>;
  onRemoveAttachment: (path: string) => void;
  onClearAttachments: () => void;
  onSubmitPrompt: (prompt: string, attachments?: UploadedAttachment[]) => Promise<void>;
  onSteer: (message: string) => Promise<void>;
  onAbort: () => Promise<void>;
  onLocalAction: (action: SlashLocalAction) => void;
  onOpenUsage: () => void;
}

function formatCompactTokens(tokens: number): string {
  return tokens >= 1000 ? `${(tokens / 1000).toFixed(1)}k` : String(tokens);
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

function formatSubmittedPrompt(text: string, markAsSubstitute: boolean, hasFiles: boolean): string {
  if (!markAsSubstitute || !hasFiles) return text;
  const tag =
    "【用户指定以下附件为替票（role=substitute），仅用于冲抵无票支出，请勿混作正常报销票】";
  return text ? `${tag}\n${text}` : tag;
}

export function ChatComposer({
  running,
  uploading,
  pendingAttachments,
  visionUnsupported = false,
  llmModel = "",
  sessionUsage,
  liveTurnTokens,
  contextTokens,
  contextWindowTokens,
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
  const [markAsSubstitute, setMarkAsSubstitute] = useState(false);
  const [menuDismissed, setMenuDismissed] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const matchedCommands = useMemo(() => filterSlashCommands(input), [input]);
  const showMenu = !menuDismissed && matchedCommands.length > 0;
  const safeIndex = matchedCommands.length > 0 ? selectedIndex % matchedCommands.length : 0;
  const canSend = input.trim().length > 0 || pendingAttachments.length > 0;

  const clearInput = () => {
    setInput("");
    setMenuDismissed(false);
    setSelectedIndex(0);
    if (textareaRef.current) textareaRef.current.style.height = "auto";
  };

  const executeCommand = async (cmd: SlashCommand) => {
    clearInput();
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
    clearInput();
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
      clearInput();
      await onSteer(text);
      return;
    }
    const attachmentsToSend = [...pendingAttachments];
    const taggedPrompt = formatSubmittedPrompt(
      text,
      markAsSubstitute,
      attachmentsToSend.length > 0,
    );
    clearInput();
    setMarkAsSubstitute(false);
    onClearAttachments();
    await onSubmitPrompt(taggedPrompt, attachmentsToSend);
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

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (showMenu && handleMenuKey(e.key)) {
      e.preventDefault();
      return;
    }
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void submit();
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const files = extractClipboardFiles(e.clipboardData.items);
    if (files.length > 0) {
      e.preventDefault();
      void onAddFiles(files);
    }
  };

  const windowTokens = contextWindowTokens > 0 ? contextWindowTokens : 64_000;
  const ctxPct = Math.min(100, Math.round((contextTokens / windowTokens) * 100));
  const usageLabel =
    running && liveTurnTokens > 0
      ? `~${formatCompactTokens(liveTurnTokens)}`
      : `${formatCompactTokens(contextTokens)} / ${formatCompactTokens(windowTokens)}`;
  const usageTitle = `模型 ${llmModel || "默认"} · 当前上下文 ${contextTokens.toLocaleString()} / ${windowTokens.toLocaleString()} tokens (${ctxPct}%) · 本批次累计 ${sessionUsage.total_tokens.toLocaleString()} tokens（输入 ${sessionUsage.prompt_tokens.toLocaleString()} · 输出 ${sessionUsage.completion_tokens.toLocaleString()}）`;

  return (
    <div className="px-4 pt-2 pb-3.5">
      <div className="relative">
        {showMenu && (
          <SlashCommandMenu
            commands={matchedCommands}
            selectedIndex={safeIndex}
            onHover={setSelectedIndex}
            onSelect={(cmd) => {
              void executeCommand(cmd);
              textareaRef.current?.focus();
            }}
          />
        )}

        <div className="apple-ease rounded-[24px] border border-black/[0.09] bg-[#f5f5f7]/85 shadow-[0_2px_10px_rgba(0,0,0,0.03)] focus-within:border-[#0071e3]/45 focus-within:bg-white focus-within:shadow-[0_4px_20px_rgba(0,113,227,0.09)]">
          <PendingAttachmentsBar
            attachments={pendingAttachments}
            visionUnsupported={visionUnsupported}
            llmModel={llmModel}
            markAsSubstitute={markAsSubstitute}
            onToggleSubstitute={setMarkAsSubstitute}
            onRemove={onRemoveAttachment}
          />

          <div className="px-4 pt-3 pb-1.5">
            <textarea
              ref={textareaRef}
              rows={1}
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                setMenuDismissed(false);
                setSelectedIndex(0);
                autoResizeTextarea(e.currentTarget);
              }}
              onKeyDown={handleKeyDown}
              onPaste={handlePaste}
              placeholder={
                running
                  ? "核验进行中，输入补充要求按 Enter 实时调整执行方向…"
                  : "输入核验指令，按 / 选择快捷操作，或拖入发票文件与收据图片…"
              }
              className="max-h-[132px] w-full resize-none bg-transparent text-[13px] leading-relaxed text-[#1d1d1f] outline-none placeholder:text-[#86868b]"
            />
          </div>

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={UPLOAD_ACCEPT}
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                void onAddFiles(e.target.files);
                e.target.value = "";
              }
            }}
            className="hidden"
          />
          <ComposerToolbar
            running={running}
            uploading={uploading}
            canSend={canSend}
            hasText={input.trim().length > 0}
            llmModel={llmModel}
            usageLabel={usageLabel}
            contextPct={ctxPct}
            usageTitle={usageTitle}
            onPickFile={() => fileInputRef.current?.click()}
            onToggleSlash={() => {
              setInput((prev) => (prev.startsWith("/") ? "" : "/"));
              setMenuDismissed(false);
              textareaRef.current?.focus();
            }}
            onOpenUsage={onOpenUsage}
            onAbort={() => void onAbort()}
            onSubmit={() => void submit()}
          />
        </div>
      </div>
    </div>
  );
}
