import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { ListPlus, Slash } from "lucide-react";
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
import { InvoiceMentionMenu, MentionedInvoicesBar } from "./InvoiceMentionMenu";
import { SlashCommandMenu } from "./SlashCommandMenu";
import { UnifiedComposer, UsageStatusButton, autoResizeTextarea } from "./UnifiedComposer";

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

function formatSubmittedPrompt(text: string, markAsSubstitute: boolean, hasFiles: boolean): string {
  if (!markAsSubstitute || !hasFiles) return text;
  const tag =
    "【用户指定以下附件为替票（role=substitute），仅用于冲抵无票支出，请勿混作正常报销票】";
  return text ? `${tag}\n${text}` : tag;
}

function buildUsageDisplay(
  running: boolean,
  liveTurnTokens: number,
  contextTokens: number,
  contextWindowTokens: number,
  llmModel: string,
  sessionUsage: { prompt_tokens: number; completion_tokens: number; total_tokens: number },
) {
  const windowTokens = contextWindowTokens > 0 ? contextWindowTokens : 64_000;
  const ctxPct = Math.min(100, Math.round((contextTokens / windowTokens) * 100));
  const usageLabel =
    running && liveTurnTokens > 0
      ? `~${formatCompactTokens(liveTurnTokens)}`
      : `${formatCompactTokens(contextTokens)} / ${formatCompactTokens(windowTokens)}`;
  const usageTitle = `模型 ${llmModel || "默认"} · 当前上下文 ${contextTokens.toLocaleString()} / ${windowTokens.toLocaleString()} tokens (${ctxPct}%) · 本批次累计 ${sessionUsage.total_tokens.toLocaleString()} tokens（输入 ${sessionUsage.prompt_tokens.toLocaleString()} · 输出 ${sessionUsage.completion_tokens.toLocaleString()}）`;
  return { ctxPct, usageLabel, usageTitle };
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
  const inputRef = useRef(input);
  inputRef.current = input;
  const enableSubstitute = useWorkbenchStore(
    (s) => s.config?.workflow?.enableSubstituteInvoices ?? true,
  );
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

  const { ctxPct, usageLabel, usageTitle } = buildUsageDisplay(
    running,
    liveTurnTokens,
    contextTokens,
    contextWindowTokens,
    llmModel,
    sessionUsage,
  );
  const hasText = input.trim().length > 0;

  return (
    <UnifiedComposer
      inputRef={textareaRef}
      value={input}
      onChange={(val) => {
        setInput(val);
        setMenuDismissed(false);
        setSelectedIndex(0);
      }}
      onCursorChange={setCursorPos}
      onKeyDown={handleKeyDown}
      placeholder={
        running
          ? "Enter 立即插话纠偏 · Alt+Enter 结束后追加…"
          : "输入指令，按 @ 引用票据修改描述，按 / 快捷操作，或拖入发票…"
      }
      accept={UPLOAD_ACCEPT}
      running={running}
      uploading={uploading}
      canSend={canSend}
      attachments={pendingAttachments}
      visionUnsupported={visionUnsupported}
      llmModel={llmModel}
      onAddFiles={(files) => void onAddFiles(files)}
      onRemoveAttachment={onRemoveAttachment}
      onSubmit={() => void submit("steer")}
      onStop={() => void onAbort()}
      showSubmitWhenRunning={hasText}
      submitTitle={running ? "立即插话纠偏（Enter）" : "发送（Enter）"}
      submitAriaLabel={running ? "插话纠偏" : "发送"}
      uploadTitle="上传发票 PDF / OFD 或图片收据"
      popupSlot={
        <>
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
        </>
      }
      topBarSlot={
        <MentionedInvoicesBar
          invoices={mentionedInvoices}
          onInspect={(id) => onInspectInvoice?.(id)}
          onRemove={(id) => setMentionedInvoices((prev) => prev.filter((item) => item.id !== id))}
        />
      }
      attachmentExtraSlot={
        enableSubstitute ? (
          <CheckboxInput
            label="作为替票导入（仅用于冲抵无票支出，不混入正常报销票）"
            size="sm"
            value={markAsSubstitute}
            onChange={setMarkAsSubstitute}
          />
        ) : undefined
      }
      leftToolbarSlot={
        <button
          type="button"
          onClick={() => {
            setInput((prev) => (prev.startsWith("/") ? "" : "/"));
            setMenuDismissed(false);
            textareaRef.current?.focus();
          }}
          title="系统快捷操作（/新建、/精简、/导出）"
          className="inline-flex h-7 items-center gap-1 rounded-full px-2 text-xs text-secondary transition-colors hover:bg-muted hover:text-primary"
        >
          <Slash className="h-3 w-3" />
          <span>快捷操作</span>
        </button>
      }
      rightStatusSlot={
        <UsageStatusButton
          running={running}
          llmModel={llmModel}
          usageLabel={usageLabel}
          ctxPct={ctxPct}
          usageTitle={usageTitle}
          onClick={onOpenUsage}
        />
      }
      extraSubmitSlot={
        running && hasText ? (
          <button
            type="button"
            disabled={uploading}
            onClick={() => void submit("follow_up")}
            title="追加到本轮完成后执行（Alt+Enter）"
            aria-label="追加指令"
            className="flex h-7 w-7 items-center justify-center rounded-full border border-border bg-card text-secondary transition-colors hover:bg-muted hover:text-primary disabled:opacity-40"
          >
            <ListPlus className="h-3.5 w-3.5" />
          </button>
        ) : undefined
      }
    />
  );
}
