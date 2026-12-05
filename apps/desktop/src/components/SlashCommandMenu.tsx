import { Command } from "lucide-react";
import type { SlashCommand } from "../lib/slashCommands";

interface SlashCommandMenuProps {
  commands: SlashCommand[];
  selectedIndex: number;
  onSelect: (cmd: SlashCommand) => void;
  onHover: (index: number) => void;
}

export function SlashCommandMenu({
  commands,
  selectedIndex,
  onSelect,
  onHover,
}: SlashCommandMenuProps) {
  if (commands.length === 0) return null;

  return (
    <div
      aria-label="快捷指令列表"
      className="apple-enter absolute right-0 bottom-full left-0 z-20 mb-2 overflow-hidden rounded-2xl border border-black/[0.08] bg-white/95 shadow-[0_12px_32px_rgba(0,0,0,0.12)] backdrop-blur-xl"
    >
      <div className="max-h-64 overflow-y-auto p-1.5">
        {commands.map((cmd, idx) => {
          const active = idx === selectedIndex;
          return (
            <button
              key={cmd.command}
              type="button"
              aria-current={active ? "true" : undefined}
              onMouseEnter={() => onHover(idx)}
              onMouseDown={(e) => {
                e.preventDefault();
                onSelect(cmd);
              }}
              className={`apple-ease flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left ${
                active
                  ? "bg-[#0071e3]/[0.09] text-[#1d1d1f]"
                  : "text-[#424245] hover:bg-black/[0.03]"
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <code
                    className={`font-mono text-[12px] font-semibold ${
                      active ? "text-[#0071e3]" : "text-[#1d1d1f]"
                    }`}
                  >
                    {cmd.command}
                  </code>
                  <span className="text-[12px] font-medium text-[#1d1d1f]">{cmd.label}</span>
                  {cmd.argHint && (
                    <span className="truncate text-[11px] text-[#86868b]">{cmd.argHint}</span>
                  )}
                </div>
                <p className="mt-0.5 truncate text-[11px] text-[#86868b]">{cmd.description}</p>
              </div>
              <span className="shrink-0 rounded-full bg-black/[0.04] px-2 py-0.5 text-[10px] font-medium text-[#86868b]">
                {cmd.group === "workflow" ? "核验" : "快捷"}
              </span>
            </button>
          );
        })}
      </div>

      <div className="flex items-center justify-between border-t border-black/[0.05] bg-[#f5f5f7]/70 px-3 py-1.5 text-[10.5px] text-[#86868b]">
        <span className="inline-flex items-center gap-1">
          <Command className="h-3 w-3" />
          支持中文别名，如 /同步、/查重、/审批
        </span>
        <span>↑↓ 选择 · Tab 补全 · Enter 执行 · Esc 关闭</span>
      </div>
    </div>
  );
}
