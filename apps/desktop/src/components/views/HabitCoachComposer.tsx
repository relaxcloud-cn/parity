import { ArrowUp, Square } from "lucide-react";
import type { RefObject } from "react";
import type { FocusHabitContext } from "../../lib/habitChatApi";
import { FocusedHabitBar } from "./FocusedHabitBar";

interface Props {
  inputRef: RefObject<HTMLTextAreaElement | null>;
  draft: string;
  hasLlm: boolean;
  sending: boolean;
  focusedHabit?: FocusHabitContext | null | undefined;
  onChangeDraft: (val: string) => void;
  onSend: (text: string) => void;
  onStop: () => void;
  onClearFocus?: (() => void) | undefined;
}

export function HabitCoachComposer({
  inputRef,
  draft,
  hasLlm,
  sending,
  focusedHabit,
  onChangeDraft,
  onSend,
  onStop,
  onClearFocus,
}: Props) {
  return (
    <div className="border-t border-border bg-card p-3">
      {focusedHabit && (
        <FocusedHabitBar
          habit={focusedHabit}
          canQuickRun={hasLlm && !sending}
          onQuickAction={onSend}
          {...(onClearFocus ? { onClear: onClearFocus } : {})}
        />
      )}
      <div className="flex items-end gap-2 rounded-2xl border border-border bg-muted px-3 py-2 focus-within:border-accent focus-within:bg-card">
        <textarea
          ref={inputRef}
          rows={2}
          value={draft}
          disabled={!hasLlm || sending}
          onChange={(e) => onChangeDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              onSend(draft);
            }
          }}
          placeholder={
            !hasLlm
              ? "请先前往「偏好设置」完成智能引擎配置…"
              : focusedHabit
                ? `直接说想怎么改「${focusedHabit.label}」…`
                : "输入报销习惯调整指令，例如：区分客户拜访与加班交通口径…"
          }
          className="max-h-28 flex-1 resize-none bg-transparent text-[12.5px] leading-relaxed text-primary outline-none placeholder:text-secondary disabled:opacity-50"
        />
        {sending ? (
          <button
            type="button"
            title="停止"
            aria-label="停止"
            onClick={onStop}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-inverted text-surface transition-opacity hover:opacity-85"
          >
            <Square className="h-3 w-3 fill-current" />
          </button>
        ) : (
          <button
            type="button"
            disabled={!hasLlm || !draft.trim()}
            onClick={() => onSend(draft)}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent-bg text-on-accent transition-opacity hover:opacity-90 active:scale-[0.96] disabled:opacity-35"
          >
            <ArrowUp className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );
}
