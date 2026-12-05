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
}

const LEVEL_COLORS: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: "bg-black/[0.05]",
  1: "bg-[#c6efd5]",
  2: "bg-[#7ee2a8]",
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

export function UsageHeatmap({ buckets }: Props) {
  const [hovered, setHovered] = useState<DayCell | null>(null);

  const weeks = useMemo(() => {
    const map = new Map(buckets.map((b) => [b.date, b]));
    const maxTokens = buckets.reduce((m, b) => Math.max(m, b.totalTokens), 0);

    const today = new Date();
    const totalWeeks = 18;
    const end = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const start = new Date(end);
    start.setDate(end.getDate() - (totalWeeks * 7 - 1));
    // Align start to Sunday
    start.setDate(start.getDate() - start.getDay());

    const cols: DayCell[][] = [];
    const cursor = new Date(start);
    while (cursor <= end) {
      const col: DayCell[] = [];
      for (let d = 0; d < 7; d++) {
        const iso = formatDateIso(cursor);
        const rec = map.get(iso);
        const totalTokens = rec?.totalTokens ?? 0;
        col.push({
          date: iso,
          totalTokens,
          runs: rec?.runs ?? 0,
          toolCalls: rec?.toolCalls ?? 0,
          level: computeLevel(totalTokens, maxTokens),
        });
        cursor.setDate(cursor.getDate() + 1);
      }
      cols.push(col);
    }
    return cols;
  }, [buckets]);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between text-[11.5px] text-[#6e6e73]">
        <span>
          {hovered ? (
            <span className="apple-num text-[#1d1d1f]">
              <strong>{hovered.date}</strong> · {hovered.totalTokens.toLocaleString()} tokens ·{" "}
              {hovered.runs} 次运行 · {hovered.toolCalls} 次工具调用
            </span>
          ) : (
            "近 18 周每日 Token 消耗热力图（悬停方格查看当日详情）"
          )}
        </span>
        <div className="flex items-center gap-1.5 text-[11px] text-[#86868b]">
          <span>少</span>
          {([0, 1, 2, 3, 4] as const).map((lvl) => (
            <span key={lvl} className={`h-3 w-3 rounded-[3px] ${LEVEL_COLORS[lvl]}`} />
          ))}
          <span>多</span>
        </div>
      </div>

      <div className="overflow-x-auto pb-1">
        <div className="inline-flex gap-1.5">
          <div className="mr-1 flex flex-col justify-between py-0.5 text-[10px] text-[#86868b]">
            <span>日</span>
            <span>二</span>
            <span>四</span>
            <span>六</span>
          </div>
          {weeks.map((week, wi) => (
            <div key={week[0]?.date ?? wi} className="flex flex-col gap-1.5">
              {week.map((cell) => (
                <button
                  key={cell.date}
                  type="button"
                  onMouseEnter={() => setHovered(cell)}
                  onMouseLeave={() => setHovered(null)}
                  aria-label={`${cell.date} ${cell.totalTokens} tokens`}
                  className={`h-3.5 w-3.5 rounded-[4px] transition-transform duration-150 hover:scale-125 ${LEVEL_COLORS[cell.level]}`}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
