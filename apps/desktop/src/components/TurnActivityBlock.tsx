import { Badge } from "@astryxdesign/core/Badge";
import { Card } from "@astryxdesign/core/Card";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Check, ChevronDown, ChevronRight, Loader2, Sparkles } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { TOOL_LABELS, type ToolTimelineItem, summarizeBusinessStages } from "../lib/toolDisplay";
import { MarkdownContent } from "./MarkdownContent";
import { ShinyText } from "./ui/ShinyText";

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
    return `正在深入分析票据（已用时 ${Math.floor(elapsedSec)}s）…`;
  }
  return tools.length === 0 ? "正在规划核验流程…" : "正在汇总核验结论…";
}

function buildCompletedTitle(tools: ToolTimelineItem[], thoughtCount: number): string {
  if (tools.length === 0) {
    return thoughtCount > 0 ? "核验分析过程" : "已完成核验";
  }
  const stages = summarizeBusinessStages(tools);
  const preview = stages.slice(0, 4).join(" · ");
  const suffix = stages.length > 4 ? " 等" : "";
  return `已完成：${preview}${suffix}`;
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
    <Card padding={0} variant={active ? "blue" : "muted"}>
      <button
        type="button"
        onClick={() => {
          setUserToggled(true);
          setExpanded((v) => !v);
        }}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left"
      >
        <HStack align="center" gap={2} className="min-w-0">
          {active ? (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-accent" />
          ) : (
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-accent" />
          )}
          <span className="truncate">
            <Text size="xsm" weight="medium" color={active ? "primary" : "secondary"}>
              <ShinyText text={title} active={active} />
            </Text>
          </span>
        </HStack>
        <HStack align="center" gap={1.5} className="shrink-0">
          {(active || elapsedSec >= 0.1) && (
            <span className="tabular-nums">
              <Text size="xsm" color="secondary">
                {elapsedSec.toFixed(1)}s
              </Text>
            </span>
          )}
          {hasDetails &&
            (expanded ? (
              <ChevronDown className="h-3.5 w-3.5 text-secondary" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 text-secondary" />
            ))}
        </HStack>
      </button>

      {expanded && hasDetails && (
        <div className="border-t border-border px-3 py-2.5">
          <VStack gap={2}>
            {steps.length > 0 && (
              <ol className="space-y-1.5 border-l border-border pl-3">
                {steps.map((step) => (
                  <li key={step.id} className="flex items-center justify-between gap-3">
                    <HStack align="center" gap={1.5} className="min-w-0">
                      {step.done ? (
                        <Check className="h-3 w-3 shrink-0 text-success" />
                      ) : (
                        <Loader2 className="h-3 w-3 shrink-0 animate-spin text-accent" />
                      )}
                      <Text size="xsm" weight="medium">
                        <ShinyText text={step.label} active={!step.done} />
                      </Text>
                      {step.count > 1 && (
                        <Badge
                          variant="neutral"
                          label={step.done ? `×${step.count}` : `${step.doneCount}/${step.count}`}
                        />
                      )}
                      {step.detail && (
                        <span className="truncate">
                          <Text size="xsm" color="secondary">
                            · {step.detail}
                          </Text>
                        </span>
                      )}
                    </HStack>
                    {step.durationSec && (
                      <span className="shrink-0 tabular-nums">
                        <Text size="xsm" color="secondary">
                          {step.durationSec}
                        </Text>
                      </span>
                    )}
                  </li>
                ))}
              </ol>
            )}
            {thoughts.length > 0 && (
              <Card padding={2} variant="default">
                <VStack gap={2}>
                  {thoughts.map((text, i) => (
                    <div
                      key={`${i}_${text.slice(0, 16)}`}
                      className={i > 0 ? "border-t border-border pt-2" : ""}
                    >
                      <MarkdownContent content={text} />
                    </div>
                  ))}
                </VStack>
              </Card>
            )}
          </VStack>
        </div>
      )}
    </Card>
  );
}
