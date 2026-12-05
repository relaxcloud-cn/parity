import { Activity, ArrowUp, Square } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import {
  type SlashCommand,
  type SlashLocalAction,
  filterSlashCommands,
  resolveSlashCommand,
} from "../lib/slashCommands";
import { SlashCommandMenu } from "./SlashCommandMenu";

interface ChatComposerProps {
  running: boolean;
  sessionUsage: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
  liveTurnTokens: number;
  onSubmitPrompt: (prompt: string) => Promise<void>;
  onSteer: (message: string) => Promise<void>;
  onAbort: () => Promise<void>;
  onLocalAction: (action: SlashLocalAction) => void;
  onOpenUsage: () => void;
}

export function ChatComposer({
  running,
  sessionUsage,
  liveTurnTokens,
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

  const matchedCommands = useMemo(() => filterSlashCommands(input), [input]);
  const showMenu = !menuDismissed && matchedCommands.length > 0;
  const safeIndex = matchedCommands.length > 0 ? selectedIndex % matchedCommands.length : 0;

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

  const submit = async () => {
    const text = input.trim();
    if (!text) return;

    const resolved = resolveSlashCommand(text);
    if (resolved) {
      setInput("");
      setMenuDismissed(false);
      setSelectedIndex(0);
      if (resolved.kind === "action") {
        onLocalAction(resolved.action);
        return;
      }
      if (!running) {
        await onSubmitPrompt(resolved.prompt);
      }
      return;
    }

    if (running) {
      setInput("");
      setMenuDismissed(false);
      await onSteer(text);
      return;
    }
    setInput("");
    setMenuDismissed(false);
    await onSubmitPrompt(text);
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
        <div className="apple-ease flex items-center gap-2 rounded-full border border-black/[0.09] bg-[#f5f5f7]/80 py-1.5 pr-1.5 pl-4 focus-within:border-[#0071e3]/50 focus-within:bg-white focus-within:shadow-[0_0_0_3px_rgba(0,113,227,0.12)]">
          <input
            ref={inputRef}
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              setMenuDismissed(false);
              setSelectedIndex(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder={
              running
                ? "运行中可直接输入插话纠偏，按回车立即转向…"
                : "输入核验指令，或输入 / 呼出快捷命令…"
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
              disabled={input.trim().length === 0}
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
