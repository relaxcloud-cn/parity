import { Activity, Clock, Cpu, Flame } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { fetchUsageOverview } from "../../lib/agentBridge";
import type { UsageOverviewPayload, UsageRunRecord } from "../../types/agui";
import { UsageHeatmap } from "../UsageHeatmap";
import { AgentTopologyPanel } from "./AgentTopologyPanel";
import { StorageUsageCard } from "./StorageUsageCard";

const STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  completed: { label: "已完成", cls: "bg-success-muted text-success" },
  error: { label: "运行异常", cls: "bg-error-muted text-error" },
  no_key: { label: "未配置引擎", cls: "bg-warning-muted text-warning" },
};

const AGENT_BADGE: Record<string, { label: string; cls: string }> = {
  invoice_auditor: { label: "报销核验助手", cls: "bg-accent-muted text-accent" },
  habit_coach: { label: "报销记忆助手", cls: "bg-[#4f46e5]/10 text-[#4338ca]" },
  habit_distiller: { label: "历史台账巡检", cls: "bg-warning-muted text-warning" },
};

const AGENT_FILTERS = [
  { id: "all", label: "全部" },
  { id: "invoice_auditor", label: "报销核验助手" },
  { id: "habit_coach", label: "报销记忆助手" },
  { id: "habit_distiller", label: "历史台账巡检" },
];

function formatCompact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

function formatLocalTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(5, 16);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const min = String(d.getMinutes()).padStart(2, "0");
  return `${mm}-${dd} ${hh}:${min}`;
}

function KpiMetricGrid({
  summary,
}: {
  summary: {
    todayTokens: number;
    last30dTokens: number;
    totalRuns: number;
    avgDurationMs: number;
  };
}) {
  const items = [
    {
      label: "今日消耗",
      value: formatCompact(summary.todayTokens),
      unit: "tokens",
      icon: <Flame className="h-4 w-4 text-warning" />,
    },
    {
      label: "近一年累计",
      value: formatCompact(summary.last30dTokens),
      unit: "tokens",
      icon: <Cpu className="h-4 w-4 text-accent" />,
    },
    {
      label: "累计核验次数",
      value: String(summary.totalRuns),
      unit: "次运行",
      icon: <Activity className="h-4 w-4 text-success" />,
    },
    {
      label: "平均单次耗时",
      value: formatDuration(summary.avgDurationMs),
      unit: "端到端响应",
      icon: <Clock className="h-4 w-4 text-[#4f46e5]" />,
    },
  ];

  return (
    <div className="grid shrink-0 grid-cols-2 gap-3 lg:grid-cols-4">
      {items.map((item) => (
        <div
          key={item.label}
          className="border border-border bg-card shadow-xs rounded-[18px] px-4 py-3.5"
        >
          <div className="flex items-center justify-between text-[11.5px] text-secondary">
            <span>{item.label}</span>
            {item.icon}
          </div>
          <div className="tabular-nums mt-2 flex items-baseline gap-1.5">
            <span className="text-[22px] font-semibold tracking-[-0.02em] text-primary">
              {item.value}
            </span>
            <span className="text-[11px] text-secondary">{item.unit}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

function RecentRunsTable({
  runs,
  selectedAgentId,
  onSelectAgent,
}: {
  runs: UsageRunRecord[];
  selectedAgentId: string;
  onSelectAgent: (id: string) => void;
}) {
  const visible =
    selectedAgentId === "all"
      ? runs
      : runs.filter((r) => (r.agentId ?? "invoice_auditor") === selectedAgentId);

  return (
    <section className="border border-border bg-card shadow-xs shrink-0 overflow-hidden rounded-[20px]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <h3 className="text-[13.5px] font-semibold tracking-[-0.01em] text-primary">
            近期处理明细
          </h3>
          <span className="tabular-nums text-[11.5px] text-secondary">
            共 {visible.length} 条记录
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-full bg-muted p-0.5">
          {AGENT_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => onSelectAgent(f.id)}
              className={`transition-colors rounded-full px-2.5 py-1 text-[11px] font-medium ${
                selectedAgentId === f.id
                  ? "bg-card text-primary shadow-xs"
                  : "text-secondary hover:text-primary"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="px-5 py-10 text-center text-[12.5px] text-secondary">
          暂无该智能体的运行记录。
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[12px]">
            <thead>
              <tr className="border-b border-border bg-muted text-[11px] text-secondary">
                <th className="px-5 py-2.5 font-medium">时间</th>
                <th className="px-3 py-2.5 font-medium">执行模块</th>
                <th className="px-3 py-2.5 font-medium">大模型</th>
                <th className="px-3 py-2.5 font-medium">状态</th>
                <th className="px-3 py-2.5 text-right font-medium">执行步骤</th>
                <th className="px-3 py-2.5 text-right font-medium">输入</th>
                <th className="px-3 py-2.5 text-right font-medium">输出</th>
                <th className="px-3 py-2.5 text-right font-medium">合计 Token</th>
                <th className="px-5 py-2.5 text-right font-medium">响应耗时</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/[0.04]">
              {visible.map((r) => {
                const badge = STATUS_BADGE[r.status] ?? {
                  label: r.status,
                  cls: "bg-muted text-secondary",
                };
                const agentBadge = AGENT_BADGE[r.agentId ?? "invoice_auditor"] ?? {
                  label: r.agentName ?? "报销核验助手",
                  cls: "bg-muted text-secondary",
                };
                return (
                  <tr key={r.runId} className="hover:bg-black/[0.015]">
                    <td className="tabular-nums px-5 py-2.5 text-secondary">
                      {formatLocalTime(r.startedAt)}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium ${agentBadge.cls}`}
                      >
                        {agentBadge.label}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 font-medium text-primary">{r.model}</td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium ${badge.cls}`}
                      >
                        {badge.label}
                      </span>
                    </td>
                    <td className="tabular-nums px-3 py-2.5 text-right text-secondary">
                      {r.toolCallsCount}
                    </td>
                    <td className="tabular-nums px-3 py-2.5 text-right text-secondary">
                      {r.promptTokens.toLocaleString()}
                    </td>
                    <td className="tabular-nums px-3 py-2.5 text-right text-secondary">
                      {r.completionTokens.toLocaleString()}
                    </td>
                    <td className="tabular-nums px-3 py-2.5 text-right font-semibold text-primary">
                      {r.totalTokens.toLocaleString()}
                    </td>
                    <td className="tabular-nums px-5 py-2.5 text-right text-secondary">
                      {formatDuration(r.durationMs)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function UsageMonitorView() {
  const [data, setData] = useState<UsageOverviewPayload | null>(null);
  const [selectedAgentId, setSelectedAgentId] = useState<string>("all");
  const [showHeatmap, setShowHeatmap] = useState(false);

  const load = useCallback(async () => {
    const res = await fetchUsageOverview();
    if (res) setData(res);
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 1500);
    return () => window.clearInterval(timer);
  }, [load]);

  const summary = {
    todayTokens: data?.summary.todayTokens ?? 0,
    last30dTokens: data?.summary.last30dTokens ?? 0,
    totalRuns: data?.summary.totalRuns ?? 0,
    errorRuns: data?.summary.errorRuns ?? 0,
    avgDurationMs: data?.summary.avgDurationMs ?? 0,
  };

  return (
    <div className="h-full w-full overflow-y-auto">
      <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-4 px-5 py-5">
        <AgentTopologyPanel
          agents={data?.agents ?? []}
          channels={data?.channels ?? []}
          liveRun={data?.liveRun}
          summary={summary}
          selectedAgentId={selectedAgentId}
          showHeatmap={showHeatmap}
          onSelectAgent={setSelectedAgentId}
          onToggleHeatmap={() => setShowHeatmap((prev) => !prev)}
          onRefresh={() => void load()}
        />

        <KpiMetricGrid summary={summary} />

        <StorageUsageCard />

        {showHeatmap && (
          <section className="border border-border bg-card shadow-xs shrink-0 rounded-[20px] p-5">
            <UsageHeatmap buckets={data?.dailyHeatmap ?? []} />
          </section>
        )}

        <RecentRunsTable
          runs={data?.recentRuns ?? []}
          selectedAgentId={selectedAgentId}
          onSelectAgent={setSelectedAgentId}
        />
      </div>
    </div>
  );
}
