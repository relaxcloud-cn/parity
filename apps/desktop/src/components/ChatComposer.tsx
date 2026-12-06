import { useEffect, useMemo, useRef, useState } from "react";
import {
  attachMentionContext,
  detectMentionQuery,
  filterMentionInvoices,
  formatMentionToken,
} from "../lib/invoiceMentions";
import {
  type SlashCommand,
  type SlashLocalAction,
  filterSlashCommands,
  resolveSlashCommand,
} from "../lib/slashCommands";
import { UPLOAD_ACCEPT } from "../lib/uploadApi";
import { useWorkbenchStore } from "../lib/useWorkbenchStore";
import type { InvoiceRow, UploadedAttachment } from "../types/agui";
import { ComposerToolbar, PendingAttachmentsBar } from "./ChatComposerParts";
import { InvoiceMentionMenu, MentionedInvoicesBar } from "./InvoiceMentionMenu";
import { SlashCommandMenu } from "./SlashCommandMenu";

interface ChatComposerProps {
  running: boolean;
  uploading: boolean;
  invoices: InvoiceRow[];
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
  onInspectInvoice?: (id: string) => void;
  onSubmitPrompt: (prompt: string, attachments?: UploadedAttachment[]) => Promise<void>;
  onSteer: (message: string, mode?: "steer" | "follow_up") => Promise<void>;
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
  invoices,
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
  onInspectInvoice,
  onSubmitPrompt,
  onSteer,
  onAbort,
  onLocalAction,
  onOpenUsage,
}: ChatComposerProps) {
  const [input, setInput] = useState("");
  const [cursorPos, setCursorPos] = useState(0);
  const [mentionedInvoices, setMentionedInvoices] = useState<InvoiceRow[]>([]);
  const [markAsSubstitute, setMarkAsSubstitute] = useState(false);
  const [menuDismissed, setMenuDismissed] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const inputRef = useRef(input);
  inputRef.current = input;
  const pendingMentionInvoice = useWorkbenchStore((s) => s.pendingMentionInvoice);
  const requestMentionInvoice = useWorkbenchStore((s) => s.requestMentionInvoice);

  useEffect(() => {
    if (!pendingMentionInvoice) return;
    const row = pendingMentionInvoice;
    requestMentionInvoice(null);
    const token = `${formatMentionToken(row)} `;
    const prev = inputRef.current;
    const sep = prev.length > 0 && !/\s$/.test(prev) ? " " : "";
    const next = `${prev}${sep}${token}`;
    inputRef.current = next;
    setInput(next);
    setCursorPos(next.length);
    setMenuDismissed(true);
    setMentionedInvoices((list) => (list.some((x) => x.id === row.id) ? list : [...list, row]));
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(next.length, next.length);
      autoResizeTextarea(el);
    });
  }, [pendingMentionInvoice, requestMentionInvoice]);

  const mentionMatch = useMemo(() => detectMentionQuery(input, cursorPos), [input, cursorPos]);
  const mentionCandidates = useMemo(
    () => (mentionMatch ? filterMentionInvoices(invoices, mentionMatch.query) : []),
    [invoices, mentionMatch],
  );
  const showMentionMenu = !menuDismissed && mentionMatch !== null;
  const matchedCommands = useMemo(
    () => (showMentionMenu ? [] : filterSlashCommands(input)),
    [input, showMentionMenu],
  );
  const showMenu = !menuDismissed && !showMentionMenu && matchedCommands.length > 0;
  const safeIndex = matchedCommands.length > 0 ? selectedIndex % matchedCommands.length : 0;
  const safeMentionIdx =
    mentionCandidates.length > 0 ? selectedIndex % mentionCandidates.length : 0;
  const canSend = input.trim().length > 0 || pendingAttachments.length > 0;

  const clearInput = () => {
    setInput("");
    setCursorPos(0);
    setMentionedInvoices([]);
    setMenuDismissed(false);
    setSelectedIndex(0);
    if (textareaRef.current) textareaRef.current.style.height = "auto";
  };

  const insertMention = (row: InvoiceRow) => {
    if (!mentionMatch) return;
    const token = `${formatMentionToken(row)} `;
    const nextText = `${input.slice(0, mentionMatch.start)}${token}${input.slice(mentionMatch.end)}`;
    const nextCursor = mentionMatch.start + token.length;
    setInput(nextText);
    setCursorPos(nextCursor);
    setSelectedIndex(0);
    setMentionedInvoices((prev) => (prev.some((x) => x.id === row.id) ? prev : [...prev, row]));
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(nextCursor, nextCursor);
      autoResizeTextarea(el);
    });
  };

  const executeCommand = (cmd: SlashCommand) => {
    clearInput();
    onLocalAction(cmd.action);
  };

  const tryRunSlash = (text: string): boolean => {
    if (!text || pendingAttachments.length > 0) return false;
    const action = resolveSlashCommand(text);
    if (!action) return false;
    clearInput();
    onLocalAction(action);
    return true;
  };

  const submit = async (steerMode: "steer" | "follow_up" = "steer") => {
    const text = input.trim();
    if (!text && pendingAttachments.length === 0) return;
    if (tryRunSlash(text)) return;
    if (running) {
      if (!text) return;
      clearInput();
      await onSteer(text, steerMode);
      return;
    }
    const attachmentsToSend = [...pendingAttachments];
    const mentionsToSend = [...mentionedInvoices];
    const basePrompt = formatSubmittedPrompt(text, markAsSubstitute, attachmentsToSend.length > 0);
    const taggedPrompt = attachMentionContext(basePrompt, mentionsToSend);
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
      setInput(picked.command);
      setMenuDismissed(true);
      return true;
    }
    if (key === "Enter" && picked) {
      executeCommand(picked);
      return true;
    }
    return false;
  };

  const handleMentionKey = (key: string): boolean => {
    if (key === "Escape") {
      setMenuDismissed(true);
      return true;
    }
    if (mentionCandidates.length === 0) return false;
    const picked = mentionCandidates[safeMentionIdx];
    if (key === "ArrowDown") {
      setSelectedIndex((prev) => (prev + 1) % mentionCandidates.length);
      return true;
    }
    if (key === "ArrowUp") {
      setSelectedIndex((prev) => (prev - 1 + mentionCandidates.length) % mentionCandidates.length);
      return true;
    }
    if ((key === "Enter" || key === "Tab") && picked) {
      insertMention(picked);
      return true;
    }
    return false;
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (showMentionMenu && handleMentionKey(e.key)) {
      e.preventDefault();
      return;
    }
    if (showMenu && handleMenuKey(e.key)) {
      e.preventDefault();
      return;
    }
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void submit(running && (e.altKey || e.metaKey) ? "follow_up" : "steer");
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
        {showMentionMenu && (
          <InvoiceMentionMenu
            invoices={mentionCandidates}
            query={mentionMatch?.query ?? ""}
            selectedIndex={safeMentionIdx}
            onHover={setSelectedIndex}
            onSelect={insertMention}
          />
        )}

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

        <div className="rounded-2xl border border-border bg-muted/60 transition-colors focus-within:border-accent focus-within:bg-surface">
          <MentionedInvoicesBar
            invoices={mentionedInvoices}
            onInspect={(id) => onInspectInvoice?.(id)}
            onRemove={(id) => setMentionedInvoices((prev) => prev.filter((item) => item.id !== id))}
          />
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
                setCursorPos(e.currentTarget.selectionStart ?? e.target.value.length);
                setMenuDismissed(false);
                setSelectedIndex(0);
                autoResizeTextarea(e.currentTarget);
              }}
              onClick={(e) => setCursorPos(e.currentTarget.selectionStart ?? input.length)}
              onKeyUp={(e) => setCursorPos(e.currentTarget.selectionStart ?? input.length)}
              onKeyDown={handleKeyDown}
              onPaste={handlePaste}
              placeholder={
                running
                  ? "Enter 立即插话纠偏 · Alt+Enter 结束后追加…"
                  : "输入指令，按 @ 引用票据修改描述，按 / 快捷操作，或拖入发票…"
              }
              className="max-h-[132px] w-full resize-none bg-transparent text-[13px] leading-relaxed text-primary outline-none placeholder:text-secondary"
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
            onFollowUp={() => void submit("follow_up")}
            onSubmit={() => void submit("steer")}
          />
        </div>
      </div>
    </div>
  );
}
