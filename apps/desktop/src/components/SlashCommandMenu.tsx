import { Card } from "@astryxdesign/core/Card";
import { HStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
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
    <div aria-label="快捷操作列表" className="absolute right-0 bottom-full left-0 z-20 mb-2">
      <Card padding={0} elevation="high">
        <div className="p-1.5">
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
                className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition-colors ${
                  active ? "bg-accent-muted text-primary" : "text-primary hover:bg-muted"
                }`}
              >
                <div className="min-w-0 flex-1">
                  <HStack align="center" gap={2}>
                    <code
                      className={`font-mono text-xs font-semibold ${
                        active ? "text-accent" : "text-primary"
                      }`}
                    >
                      {cmd.command}
                    </code>
                    <Text size="xsm" weight="medium">
                      {cmd.label}
                    </Text>
                  </HStack>
                  <div className="mt-0.5 truncate">
                    <Text size="xsm" color="secondary">
                      {cmd.description}
                    </Text>
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between border-t border-border bg-muted px-3 py-1.5">
          <HStack align="center" gap={1}>
            <Command className="h-3 w-3 text-secondary" />
            <Text size="xsm" color="secondary">
              系统快捷操作 · 兼容 /new、/compact、/export
            </Text>
          </HStack>
          <Text size="xsm" color="secondary">
            ↑↓ 选择 · Enter 执行 · Esc 关闭
          </Text>
        </div>
      </Card>
    </div>
  );
}
