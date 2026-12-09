import { Check, ChevronDown, ChevronUp, Loader2, Square, X } from "lucide-react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useShallow } from "zustand/react/shallow";
import { type InboxActivityStep, useInboxIngestStore } from "../../lib/useInboxIngestStore";

function formatElapsed(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function ActivityStatusIcon({ running, hasError }: { running: boolean; hasError: boolean }) {
  if (running) return <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-accent" />;
  if (hasError) return <X className="h-3.5 w-3.5 shrink-0 text-error" />;
  return <Check className="h-3.5 w-3.5 shrink-0 text-success" />;
}

function ActivityCardBody({
  steps,
  streamText,
  error,
}: {
  steps: InboxActivityStep[];
  streamText: string;
  error: string | null;
}) {
  return (
    <div className="space-y-2 border-t border-border px-3 py-2.5 text-[12px]">
      {steps.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {steps.map((st) => (
            <span
              key={st.id}
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] ${
                st.done ? "bg-muted text-secondary" : "bg-accent-muted font-medium text-accent"
              }`}
            >
              {st.done ? (
                <Check className="h-3 w-3 text-success" />
              ) : (
                <Loader2 className="h-3 w-3 animate-spin text-accent" />
              )}
              {st.label}
            </span>
          ))}
        </div>
      )}

      {error && <div className="text-[12px] text-error">{error}</div>}

      {streamText && (
        <div className="max-h-[200px] overflow-y-auto text-[12px] leading-relaxed text-primary [&_li]:my-0.5 [&_ol]:list-decimal [&_ol]:pl-4 [&_p]:my-1 [&_ul]:list-disc [&_ul]:pl-4">
          <Markdown remarkPlugins={[remarkGfm]}>{streamText}</Markdown>
        </div>
      )}
    </div>
  );
}

export function InboxActivityCard() {
  const {
    running,
    elapsedSec,
    label,
    steps,
    streamText,
    error,
    collapsed,
    queuedCount,
    stop,
    toggleCollapsed,
    dismiss,
  } = useInboxIngestStore(
    useShallow((s) => ({
      running: s.running,
      elapsedSec: s.elapsedSec,
      label: s.label,
      steps: s.steps,
      streamText: s.streamText,
      error: s.error,
      collapsed: s.collapsed,
      queuedCount: s.queuedCount,
      stop: s.stop,
      toggleCollapsed: s.toggleCollapsed,
      dismiss: s.dismiss,
    })),
  );

  if (!running && !label && !streamText && !error) return null;

  const doneCount = steps.filter((s) => s.done).length;
  const titleText = running ? `${label}…` : error ? `${label}失败` : `${label}完成`;

  return (
    <div className="mx-4 mb-2 overflow-hidden rounded-xl border border-border bg-card shadow-xs">
      <div className="flex items-center justify-between gap-2 bg-muted/45 px-3 py-2 text-[12px]">
        <button
          type="button"
          onClick={toggleCollapsed}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          <ActivityStatusIcon running={running} hasError={Boolean(error)} />
          <span className="truncate font-medium text-primary">{titleText}</span>
          <span className="tabular-nums shrink-0 text-[11px] text-secondary">
            {formatElapsed(elapsedSec)}
          </span>
          {steps.length > 0 && (
            <span className="tabular-nums shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10.5px] text-secondary">
              {doneCount}/{steps.length} 步
            </span>
          )}
          {queuedCount > 0 && (
            <span className="tabular-nums shrink-0 rounded-full bg-accent-muted px-2 py-0.5 text-[10.5px] font-medium text-accent">
              排队 +{queuedCount}
            </span>
          )}
        </button>

        <div className="flex shrink-0 items-center gap-1.5">
          {running ? (
            <button
              type="button"
              onClick={stop}
              className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-2 py-0.5 text-[11px] text-secondary hover:text-primary"
            >
              <Square className="h-2.5 w-2.5" />
              停止
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={toggleCollapsed}
                className="rounded-md p-1 text-secondary hover:bg-muted hover:text-primary"
                aria-label={collapsed ? "展开详情" : "收起详情"}
              >
                {collapsed ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronUp className="h-3.5 w-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={dismiss}
                className="rounded-md p-1 text-secondary hover:bg-muted hover:text-primary"
                aria-label="关闭任务卡"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </>
          )}
        </div>
      </div>

      {!collapsed && <ActivityCardBody steps={steps} streamText={streamText} error={error} />}
    </div>
  );
}
