import { Sparkles, X } from "lucide-react";
import type { FocusHabitContext } from "../../lib/habitChatApi";

interface Props {
  habit: FocusHabitContext;
  canQuickRun: boolean;
  onQuickAction: (prompt: string) => void;
  onClear?: () => void;
}

export function FocusedHabitBar({ habit, canQuickRun, onQuickAction, onClear }: Props) {
  return (
    <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent bg-accent-muted px-3 py-1.5">
      <div className="flex min-w-0 items-center gap-1.5 text-[11.5px]">
        <Sparkles className="h-3 w-3 shrink-0 text-accent" />
        <span className="shrink-0 font-semibold text-accent">{habit.label}</span>
        <span className="truncate text-secondary" title={habit.content}>
          · {habit.content}
        </span>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {canQuickRun && (
          <>
            <button
              type="button"
              onClick={() => onQuickAction("帮我把这条习惯的表述精简清晰，去掉冗余")}
              className="transition-colors rounded-full bg-card px-2 py-0.5 text-[10.5px] font-medium text-accent ring-1 ring-[#3b5bdb]/20 hover:bg-accent-bg hover:text-white"
            >
              精简表述
            </button>
            <button
              type="button"
              onClick={() => onQuickAction("帮我检查这条习惯是否需要按场景拆分细化")}
              className="transition-colors rounded-full bg-card px-2 py-0.5 text-[10.5px] font-medium text-accent ring-1 ring-[#3b5bdb]/20 hover:bg-accent-bg hover:text-white"
            >
              拆分细化
            </button>
          </>
        )}
        {onClear && (
          <button
            type="button"
            onClick={onClear}
            title="取消引用"
            className="rounded-full p-0.5 text-secondary hover:bg-muted hover:text-primary"
          >
            <X className="h-3 w-3" />
          </button>
        )}
      </div>
    </div>
  );
}
