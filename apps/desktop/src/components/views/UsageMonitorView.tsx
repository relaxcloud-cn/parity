import { Activity, Clock, Cpu, Flame, RefreshCw, Wrench } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { fetchUsageOverview } from "../../lib/agentBridge";
import type { LiveRunSnapshot, UsageOverviewPayload, UsageRunRecord } from "../../types/agui";
import { UsageHeatmap } from "../UsageHeatmap";

function formatCompact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

function summarizeToolCounts(tools: string[]): { name: string; count: number }[] {
  const map = new Map<string, number>();
  for (const t of tools) {
    map.set(t, (map.get(t) ?? 0) + 1);
  }
  return Array.from(map.entries()).map(([name, count]) => ({ name, count }));
}

function LiveStatusBanner({
  live,
  onRefresh,
}: {
  live: LiveRunSnapshot | undefined;
  onRefresh: () => void;
}) {
  const active = Boolean(live?.active);
  const toolCounts = summarizeToolCounts(live?.toolCalls ?? []);

  return (
    <section className="apple-surface rounded-[20px] p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span
            className={`flex h-9 w-9 items-center justify-center rounded-xl ${
              active ? "bg-[#0071e3]/12 text-[#0071e3]" : "bg-black/[0.05] text-[#6e6e73]"
            }`}
          >
            <Activity className={`h-4 w-4 ${active ? "animate-pulse" : ""}`} />
          </span>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-[14px] font-semibold tracking-[-0.01em] text-[#1d1d1f]">
                实时运行态势
              </h2>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                  active ? "bg-[#0071e3]/12 text-[#0071e3]" : "bg-[#34c759]/12 text-[#1d7a36]"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    active ? "animate-pulse bg-[#0071e3]" : "bg-[#34c759]"
                  }`}
                />
                {active ? "正在执行" : "空闲待命"}
              </span>
            </div>
            <p className="mt-0.5 text-[12px] text-[#6e6e73]">
              {active && live
                ? `${live.currentPhase}${live.promptPreview ? ` · ${live.promptPreview}` : ""}`
                : "当前无运行中的核验任务，发起对话或同步票据时此处自动实时刷新。"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {active && live && (
            <div className="apple-num flex items-center gap-3 rounded-full bg-[#f5f5f7] px-3.5 py-1.5 text-[12px] text-[#1d1d1f]">
              <span>{formatCompact(live.totalTokens)} tokens</span>
              <span className="text-black/15">|</span>
              <span>{formatDuration(live.elapsedMs)}</span>
            </div>
          )}
          <button
            type="button"
            onClick={onRefresh}
            className="apple-ease inline-flex items-center gap-1.5 rounded-full border border-black/[0.08] bg-white px-3 py-1.5 text-[11.5px] font-medium text-[#424245] hover:bg-[#f5f5f7]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            刷新
          </button>
        </div>
      </div>

      {toolCounts.length > 0 && (
        <div className="mt-3.5 flex flex-wrap gap-1.5 border-t border-black/[0.05] pt-3">
          {toolCounts.map((item) => (
            <span
              key={item.name}
              className="apple-num inline-flex items-center gap-1 rounded-full bg-[#f5f5f7] px-2.5 py-1 text-[11px] font-medium text-[#424245]"
            >
              <Wrench className="h-3 w-3 text-[#86868b]" />
              {item.name}
              {item.count > 1 ? ` ×${item.count}` : ""}
            </span>
          ))}
        </div>
      )}
    </section>
  );
}

function RecentRunsTable({ runs }: { runs: UsageRunRecord[] }) {
  return (
    <section className="apple-surface rounded-[20px] p-5">
      <h3 className="text-[13.5px] font-semibold text-[#1d1d1f]">最近运行明细</h3>
      <div className="mt-3 overflow-x-auto rounded-2xl border border-black/[0.06]">
        <table className="w-full border-collapse text-left text-[12px]">
          <thead className="border-b border-black/[0.06] bg-[#f5f5f7] text-[11px] font-semibold text-[#6e6e73]">
            <tr>
              <th className="px-3.5 py-2.5">时间</th>
              <th className="px-3.5 py-2.5">模型</th>
              <th className="px-3.5 py-2.5">状态</th>
              <th className="px-3.5 py-2.5 text-right">步骤数</th>
              <th className="px-3.5 py-2.5 text-right">输入</th>
              <th className="px-3.5 py-2.5 text-right">输出</th>
              <th className="px-3.5 py-2.5 text-right">合计 Token</th>
              <th className="px-3.5 py-2.5 text-right">耗时</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-black/[0.05] bg-white">
            {runs.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-[#86868b]">
                  暂无运行记录，发起一次核验对话后即可在此查看开销明细。
                </td>
              </tr>
            ) : (
              runs.map((r) => (
                <tr key={r.runId} className="hover:bg-[#f5f5f7]/60">
                  <td className="apple-num px-3.5 py-2.5 text-[#424245]">
                    {r.startedAt.replace("T", " ").slice(5, 16)}
                  </td>
                  <td className="px-3.5 py-2.5 font-medium text-[#1d1d1f]">{r.model}</td>
                  <td className="px-3.5 py-2.5">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium ${
                        r.status === "completed"
                          ? "bg-[#34c759]/12 text-[#1d7a36]"
                          : "bg-[#ff9500]/12 text-[#b25000]"
                      }`}
                    >
                      {r.status === "completed" ? "已完成" : r.status}
                    </span>
                  </td>
                  <td className="apple-num px-3.5 py-2.5 text-right text-[#424245]">
                    {r.toolCallsCount}
                  </td>
                  <td className="apple-num px-3.5 py-2.5 text-right text-[#6e6e73]">
                    {r.promptTokens.toLocaleString()}
                  </td>
                  <td className="apple-num px-3.5 py-2.5 text-right text-[#6e6e73]">
                    {r.completionTokens.toLocaleString()}
                  </td>
                  <td className="apple-num px-3.5 py-2.5 text-right font-semibold text-[#1d1d1f]">
                    {r.totalTokens.toLocaleString()}
                  </td>
                  <td className="apple-num px-3.5 py-2.5 text-right text-[#6e6e73]">
                    {formatDuration(r.durationMs)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function UsageMonitorView() {
  const [data, setData] = useState<UsageOverviewPayload | null>(null);

  const load = useCallback(async () => {
    const res = await fetchUsageOverview();
    if (res) setData(res);
  }, []);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 1500);
    return () => clearInterval(timer);
  }, [load]);

  const summary = data?.summary;
  const kpis = [
    {
      label: "今日消耗",
      value: formatCompact(summary?.todayTokens ?? 0),
      sub: "tokens",
      icon: Flame,
      accent: "text-[#ff9500]",
    },
    {
      label: "近 120 日累计",
      value: formatCompact(summary?.last30dTokens ?? 0),
      sub: "tokens",
      icon: Cpu,
      accent: "text-[#0071e3]",
    },
    {
      label: "累计核验次数",
      value: String(summary?.totalRuns ?? 0),
      sub: "次运行",
      icon: Activity,
      accent: "text-[#1d7a36]",
    },
    {
      label: "平均单次耗时",
      value: formatDuration(summary?.avgDurationMs ?? 0),
      sub: "端到端响应",
      icon: Clock,
      accent: "text-[#5856d6]",
    },
  ];

  return (
    <div className="apple-enter flex h-full flex-col gap-3.5 overflow-y-auto pb-4">
      <LiveStatusBanner live={data?.liveRun} onRefresh={() => void load()} />

      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        {kpis.map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.label} className="apple-surface rounded-[20px] p-4">
              <div className="flex items-center justify-between text-[12px] text-[#6e6e73]">
                <span>{card.label}</span>
                <Icon className={`h-4 w-4 ${card.accent}`} />
              </div>
              <div className="apple-num mt-2 flex items-baseline gap-1.5">
                <span className="text-[22px] font-semibold tracking-[-0.02em] text-[#1d1d1f]">
                  {card.value}
                </span>
                <span className="text-[11.5px] text-[#86868b]">{card.sub}</span>
              </div>
            </div>
          );
        })}
      </div>

      <section className="apple-surface rounded-[20px] p-5">
        <UsageHeatmap buckets={data?.dailyHeatmap ?? []} />
      </section>

      <RecentRunsTable runs={data?.recentRuns ?? []} />
    </div>
  );
}
