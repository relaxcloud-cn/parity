import { useMemo, useState } from "react";
import type { DailyUsageBucket } from "../types/agui";

interface Props {
  buckets: DailyUsageBucket[];
}

interface DayCell {
  date: string;
  totalTokens: number;
  runs: number;
  toolCalls: number;
  level: 0 | 1 | 2 | 3 | 4;
  future: boolean;
}

const LEVEL_COLORS: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: "bg-[#ebedf0]",
  1: "bg-[#b7ebcd]",
  2: "bg-[#6fd89c]",
  3: "bg-[#2ec46a]",
  4: "bg-[#15803d]",
};

function formatDateIso(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function computeLevel(tokens: number, maxTokens: number): 0 | 1 | 2 | 3 | 4 {
  if (tokens <= 0 || maxTokens <= 0) return 0;
  const ratio = tokens / maxTokens;
  if (ratio <= 0.25) return 1;
  if (ratio <= 0.5) return 2;
  if (ratio <= 0.75) return 3;
  return 4;
}

function buildWeekColumn(
  cursor: Date,
  end: Date,
  map: Map<string, DailyUsageBucket>,
  maxTokens: number,
): DayCell[] {
  const col: DayCell[] = [];
  for (let d = 0; d < 7; d++) {
    const iso = formatDateIso(cursor);
    const future = cursor > end;
    const rec = future ? undefined : map.get(iso);
    const totalTokens = rec?.totalTokens ?? 0;
    col.push({
      date: iso,
      totalTokens,
      runs: rec?.runs ?? 0,
      toolCalls: rec?.toolCalls ?? 0,
      level: future ? 0 : computeLevel(totalTokens, maxTokens),
      future,
    });
    cursor.setDate(cursor.getDate() + 1);
  }
  return col;
}

function buildHeatmapGrid(buckets: DailyUsageBucket[]) {
  const map = new Map(buckets.map((b) => [b.date, b]));
  const maxTokens = buckets.reduce((m, b) => Math.max(m, b.totalTokens), 0);
  const yearTokens = buckets.reduce((s, b) => s + b.totalTokens, 0);
  const yearRuns = buckets.reduce((s, b) => s + b.runs, 0);

  const today = new Date();
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const start = new Date(end);
  start.setDate(end.getDate() - 52 * 7);
  start.setDate(start.getDate() - start.getDay());

  const weeks: DayCell[][] = [];
  const monthLabels: { colIndex: number; label: string }[] = [];
  let lastMonth = -1;
  const cursor = new Date(start);

  while (weeks.length < 53) {
    const colMonth = cursor.getMonth();
    const prevCol = monthLabels[monthLabels.length - 1]?.colIndex ?? -10;
    if (colMonth !== lastMonth && weeks.length - prevCol >= 3 && 53 - weeks.length >= 3) {
      monthLabels.push({ colIndex: weeks.length, label: `${colMonth + 1}月` });
      lastMonth = colMonth;
    } else if (colMonth !== lastMonth) {
      lastMonth = colMonth;
    }
    weeks.push(buildWeekColumn(cursor, end, map, maxTokens));
  }
  return { weeks, monthLabels, yearTokens, yearRuns };
}

export function UsageHeatmap({ buckets }: Props) {
  const [hovered, setHovered] = useState<DayCell | null>(null);
  const { weeks, monthLabels, yearTokens, yearRuns } = useMemo(
    () => buildHeatmapGrid(buckets),
    [buckets],
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-primary">年度调用热力图</span>
          <span className="tabular-nums text-secondary">
            近一年累计 {yearTokens.toLocaleString()} tokens · {yearRuns} 次运行
          </span>
        </div>
        <div className="tabular-nums text-[11.5px] text-secondary">
          {hovered && !hovered.future ? (
            <span>
              <strong>{hovered.date}</strong> · {hovered.totalTokens.toLocaleString()} tokens ·{" "}
              {hovered.runs} 次运行 · {hovered.toolCalls} 步调用
            </span>
          ) : (
            <span className="text-secondary">悬停任意日期方格查看明细</span>
          )}
        </div>
      </div>

      <div className="w-full">
        <div className="mb-1.5 flex items-center pl-6">
          <div className="relative h-4 flex-1 overflow-hidden text-[10.5px] text-secondary">
            {monthLabels.map((m) => (
              <span
                key={`${m.colIndex}_${m.label}`}
                style={{ left: `${(m.colIndex / weeks.length) * 100}%` }}
                className="absolute top-0 whitespace-nowrap"
              >
                {m.label}
              </span>
            ))}
          </div>
        </div>

        <div className="flex items-stretch gap-2">
          <div className="flex w-4 shrink-0 flex-col justify-between py-0.5 text-[10px] text-secondary">
            <span />
            <span>一</span>
            <span />
            <span>三</span>
            <span />
            <span>五</span>
            <span />
          </div>

          <div
            className="grid flex-1 gap-[3px]"
            style={{ gridTemplateColumns: `repeat(${weeks.length}, minmax(0, 1fr))` }}
          >
            {weeks.map((week) => (
              <div key={week[0]?.date} className="grid grid-rows-7 gap-[3px]">
                {week.map((cell) => (
                  <button
                    key={cell.date}
                    type="button"
                    disabled={cell.future}
                    onMouseEnter={() => setHovered(cell)}
                    onMouseLeave={() => setHovered(null)}
                    aria-label={`${cell.date} ${cell.totalTokens} tokens`}
                    className={`aspect-square w-full rounded-[3px] transition-transform duration-150 ${
                      cell.future
                        ? "cursor-default bg-transparent"
                        : `${LEVEL_COLORS[cell.level]} hover:scale-125 hover:ring-1 hover:ring-black/20`
                    }`}
                  />
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="flex items-center justify-end gap-1.5 text-[11px] text-secondary">
        <span>少</span>
        {([0, 1, 2, 3, 4] as const).map((lvl) => (
          <span key={lvl} className={`h-2.5 w-2.5 rounded-[2.5px] ${LEVEL_COLORS[lvl]}`} />
        ))}
        <span>多</span>
      </div>
    </div>
  );
}
