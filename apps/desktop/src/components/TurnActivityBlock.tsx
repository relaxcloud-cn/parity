import { Check, ChevronDown, ChevronRight, Loader2, Sparkles } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { TOOL_LABELS, type ToolTimelineItem } from "../lib/toolDisplay";
import { MarkdownContent } from "./MarkdownContent";

interface AggregatedStep {
  id: string;
  label: string;
  detail?: string;
  done: boolean;
  count: number;
  doneCount: number;
  durationSec?: string;
}

function computeDurationSec(t: ToolTimelineItem): string | undefined {
  if (!t.startedAt || !t.finishedAt || t.finishedAt < t.startedAt) return undefined;
  return `${((t.finishedAt - t.startedAt) / 1000).toFixed(1)}s`;
}

function canMergeStep(
  prev: AggregatedStep | undefined,
  label: string,
  t: ToolTimelineItem,
): boolean {
  return Boolean(prev && prev.label === label && !t.detail && !prev.detail);
}

function aggregateSteps(tools: ToolTimelineItem[]): AggregatedStep[] {
  const rows: AggregatedStep[] = [];
  for (const t of tools) {
    const label = TOOL_LABELS[t.toolName] ?? "执行票据处理";
    const prev = rows[rows.length - 1];
    if (prev && canMergeStep(prev, label, t)) {
      prev.count += 1;
      prev.doneCount += t.done ? 1 : 0;
      prev.done = prev.doneCount === prev.count;
      continue;
    }
    const dur = computeDurationSec(t);
    rows.push({
      id: t.id,
      label,
      ...(t.detail ? { detail: t.detail } : {}),
      done: t.done,
      count: 1,
      doneCount: t.done ? 1 : 0,
      ...(dur ? { durationSec: dur } : {}),
    });
  }
  return rows;
}

function buildActiveTitle(tools: ToolTimelineItem[], elapsedSec: number): string {
  const runningTool = [...tools].reverse().find((t) => !t.done);
  if (runningTool) {
    const label = TOOL_LABELS[runningTool.toolName] ?? "执行票据处理";
    return runningTool.detail ? `正在${label}（${runningTool.detail}）…` : `正在${label}…`;
  }
  if (elapsedSec >= 10) {
    return `模型深度推理中（已等待 ${Math.floor(elapsedSec)}s，可随时点击停止）`;
  }
  return tools.length === 0 ? "正在理解需求并规划核验步骤…" : "正在汇总核验结论…";
}

function buildCompletedTitle(tools: ToolTimelineItem[], thoughtCount: number): string {
  if (tools.length === 0) {
    return thoughtCount > 0 ? "核验思考与分析过程" : "已完成核验";
  }
  const uniqueLabels: string[] = [];
  for (const t of tools) {
    const label = TOOL_LABELS[t.toolName] ?? "票据处理";
    if (!uniqueLabels.includes(label)) uniqueLabels.push(label);
  }
  const preview = uniqueLabels.slice(0, 3).join("、");
  const suffix = uniqueLabels.length > 3 ? " 等" : "";
  const thoughtNote = thoughtCount > 0 ? " · 含思考过程" : "";
  return `已完成 ${tools.length} 步核验（${preview}${suffix}）${thoughtNote}`;
}

function buildHeaderTitle(
  tools: ToolTimelineItem[],
  active: boolean,
  elapsedSec: number,
  thoughtCount: number,
): string {
  return active ? buildActiveTitle(tools, elapsedSec) : buildCompletedTitle(tools, thoughtCount);
}

export function TurnActivityBlock({
  tools,
  thoughts = [],
  active,
}: {
  tools: ToolTimelineItem[];
  thoughts?: string[];
  active: boolean;
}) {
  const [expanded, setExpanded] = useState(active);
  const [userToggled, setUserToggled] = useState(false);
  const [mountTime] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!userToggled) {
      setExpanded(active);
    }
  }, [active, userToggled]);

  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [active]);

  const startMs = tools[0]?.startedAt ?? mountTime;
  const endMs = active
    ? now
    : tools.reduce((max, t) => Math.max(max, t.finishedAt ?? t.startedAt ?? max), startMs);
  const elapsedSec = Math.max(0, (endMs - startMs) / 1000);

  const steps = useMemo(() => aggregateSteps(tools), [tools]);
  const title = buildHeaderTitle(tools, active, elapsedSec, thoughts.length);
  const hasDetails = steps.length > 0 || thoughts.length > 0;

  return (
    <div
      className={`apple-enter rounded-2xl border transition-colors ${
        active
          ? "border-[#0071e3]/20 bg-[#f5f9ff]/80"
          : "border-black/[0.06] bg-[#f5f5f7]/70 hover:bg-[#f5f5f7]"
      }`}
    >
      <button
        type="button"
        onClick={() => {
          setUserToggled(true);
          setExpanded((v) => !v);
        }}
        className="flex w-full items-center justify-between gap-2 px-3.5 py-2 text-left text-[12px]"
      >
        <span className="flex min-w-0 items-center gap-2">
          {active ? (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#0071e3]" />
          ) : (
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#0071e3]" />
          )}
          <span className={`truncate font-medium ${active ? "text-[#1d1d1f]" : "text-[#424245]"}`}>
            {title}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-2 text-[11px] text-[#86868b]">
          {(active || elapsedSec >= 0.1) && (
            <span className="apple-num">{elapsedSec.toFixed(1)}s</span>
          )}
          {hasDetails &&
            (expanded ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" />
            ))}
        </span>
      </button>

      {expanded && hasDetails && (
        <div className="space-y-2.5 border-t border-black/[0.05] px-3.5 py-2.5">
          {steps.length > 0 && (
            <ol className="space-y-1.5 border-l border-black/[0.09] pl-3">
              {steps.map((step) => (
                <li
                  key={step.id}
                  className="flex items-center justify-between gap-3 text-[11.5px] leading-snug"
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    {step.done ? (
                      <Check className="h-3 w-3 shrink-0 text-[#34c759]" />
                    ) : (
                      <Loader2 className="h-3 w-3 shrink-0 animate-spin text-[#0071e3]" />
                    )}
                    <span className="font-medium text-[#1d1d1f]">{step.label}</span>
                    {step.count > 1 && (
                      <span className="rounded-full bg-black/[0.05] px-1.5 py-0.2 text-[10.5px] text-[#6e6e73]">
                        {step.done ? `×${step.count}` : `${step.doneCount}/${step.count}`}
                      </span>
                    )}
                    {step.detail && (
                      <span className="truncate text-[#6e6e73]">· {step.detail}</span>
                    )}
                  </span>
                  {step.durationSec && (
                    <span className="apple-num shrink-0 text-[10.5px] text-[#86868b]">
                      {step.durationSec}
                    </span>
                  )}
                </li>
              ))}
            </ol>
          )}
          {thoughts.length > 0 && (
            <div className="space-y-2 rounded-xl border border-black/[0.05] bg-white/75 px-3 py-2 text-[11.5px] text-[#424245]">
              {thoughts.map((text, i) => (
                <div
                  key={`${i}_${text.slice(0, 16)}`}
                  className={i > 0 ? "border-t border-black/[0.05] pt-2" : ""}
                >
                  <MarkdownContent content={text} />
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
