import {
  Activity,
  BookOpenCheck,
  ChevronDown,
  ChevronUp,
  Cpu,
  FileCheck2,
  Mail,
  RefreshCw,
  ScanText,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import type {
  AgentNodeTelemetry,
  LiveRunSnapshot,
  ServiceChannelTelemetry,
} from "../../types/agui";
import { FlowConnectorSvg, resolveActiveChannelIndices } from "./TopologyConnectors";

interface Props {
  agents: AgentNodeTelemetry[];
  channels: ServiceChannelTelemetry[];
  liveRun: LiveRunSnapshot | undefined;
  summary: {
    todayTokens: number;
    totalRuns: number;
    errorRuns: number;
    avgDurationMs: number;
  };
  selectedAgentId: string;
  showHeatmap: boolean;
  onSelectAgent: (agentId: string) => void;
  onToggleHeatmap: () => void;
  onRefresh: () => void;
}

function formatCompact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

function formatDuration(ms: number): string {
  if (ms <= 0) return "—";
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

function AgentNodeIcon({ id, active }: { id: string; active: boolean }) {
  const cls = active ? "h-4 w-4 text-[#0071e3]" : "h-4 w-4 text-[#424245]";
  if (id === "habit_coach") return <BookOpenCheck className={cls} />;
  if (id === "habit_distiller") return <Sparkles className={cls} />;
  return <FileCheck2 className={cls} />;
}

function ChannelIcon({ id }: { id: string }) {
  if (id === "feishu_service") return <Mail className="h-3.5 w-3.5 text-[#424245]" />;
  if (id === "ocr_engine") return <ScanText className="h-3.5 w-3.5 text-[#424245]" />;
  return <Cpu className="h-3.5 w-3.5 text-[#0071e3]" />;
}

function channelDotClass(status: string): string {
  if (status === "active") return "animate-pulse bg-[#0071e3]";
  if (status === "ready") return "bg-[#34c759]";
  if (status === "unconfigured") return "bg-[#ff3b30]";
  return "bg-[#8e8e93]";
}

function AgentCard({
  node,
  selected,
  onClick,
}: {
  node: AgentNodeTelemetry;
  selected: boolean;
  onClick: () => void;
}) {
  const running = node.status === "running";
  const borderCls = running
    ? "border-[#0071e3]/50 bg-[#0071e3]/[0.05] shadow-[0_0_0_3px_rgba(0,113,227,0.08)]"
    : selected
      ? "border-[#0071e3]/35 bg-[#f4f8ff]"
      : "border-black/[0.08] bg-white hover:border-black/[0.16]";

  return (
    <button
      type="button"
      onClick={onClick}
      className={`apple-ease flex h-[60px] w-full items-center justify-between gap-3 rounded-[14px] border px-3.5 text-left ${borderCls}`}
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-black/[0.04]">
          <AgentNodeIcon id={node.id} active={running} />
        </span>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                running ? "animate-pulse bg-[#0071e3]" : "bg-[#34c759]"
              }`}
            />
            <span className="truncate text-[12.5px] font-semibold text-[#1d1d1f]">{node.name}</span>
          </div>
          <p className="mt-0.5 truncate text-[11px] text-[#86868b]">
            {running ? node.currentPhase : node.role}
          </p>
        </div>
      </div>
      <div className="apple-num shrink-0 text-right">
        <div className="text-[12px] font-semibold text-[#1d1d1f]">{node.runs} 次</div>
        <div className="text-[10.5px] text-[#86868b]">{formatCompact(node.totalTokens)} tokens</div>
      </div>
    </button>
  );
}

function ChannelCapsule({
  ch,
  liveRun,
}: {
  ch: ServiceChannelTelemetry;
  liveRun: LiveRunSnapshot | undefined;
}) {
  const isLiveLlm = ch.id === "llm_engine" && Boolean(liveRun?.active);
  return (
    <div
      className={`flex h-[60px] flex-col justify-center rounded-[14px] border px-3.5 ${
        isLiveLlm ? "border-[#0071e3]/45 bg-[#0071e3]/[0.04]" : "border-black/[0.08] bg-[#fbfbfd]"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className={`h-2 w-2 shrink-0 rounded-full ${channelDotClass(ch.status)}`} />
          <ChannelIcon id={ch.id} />
          <span className="truncate text-[12.5px] font-medium text-[#1d1d1f]">{ch.name}</span>
          <span className="apple-num hidden truncate rounded-md bg-black/[0.05] px-1.5 py-0.5 text-[10.5px] text-[#424245] sm:inline">
            {ch.subtitle}
          </span>
        </div>
        <span className="shrink-0 text-[11px] font-medium text-[#6e6e73]">
          {isLiveLlm && liveRun ? formatDuration(liveRun.elapsedMs) : ch.statusLabel}
        </span>
      </div>
      {isLiveLlm && (
        <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-[#0071e3]/15">
          <div className="h-full w-2/3 animate-pulse rounded-full bg-[#0071e3]" />
        </div>
      )}
    </div>
  );
}

function resolveHubPhase(
  liveRun: LiveRunSnapshot | undefined,
  agents: AgentNodeTelemetry[],
  activeIdx: number,
): string {
  if (liveRun?.active) return liveRun.currentPhase;
  if (activeIdx >= 0) return agents[activeIdx]?.currentPhase ?? "协同中枢就绪";
  return "协同中枢就绪";
}

export function AgentTopologyPanel({
  agents,
  channels,
  liveRun,
  summary,
  selectedAgentId,
  showHeatmap,
  onSelectAgent,
  onToggleHeatmap,
  onRefresh,
}: Props) {
  const activeIdx = agents.findIndex((a) => a.status === "running");
  const isBusy = Boolean(liveRun?.active || activeIdx >= 0);
  const hubPhase = resolveHubPhase(liveRun, agents, activeIdx);
  const inActiveIndices = activeIdx >= 0 ? [activeIdx] : [];
  const inReadyIndices = agents.map((_, idx) => idx);
  const outActiveIndices = resolveActiveChannelIndices(channels, liveRun, isBusy);
  const outReadyIndices = channels
    .map((ch, idx) => (ch.status === "ready" || ch.status === "active" ? idx : -1))
    .filter((idx) => idx >= 0);

  return (
    <section className="apple-surface shrink-0 overflow-hidden rounded-[22px]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-black/[0.05] px-5 py-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-[14px] font-semibold tracking-[-0.01em] text-[#1d1d1f]">
              智能协同与引擎链路
            </h2>
            <span className="rounded-full bg-black/[0.05] px-2 py-0.5 text-[10.5px] font-medium text-[#6e6e73]">
              {agents.length} 位协同角色在线
            </span>
          </div>
          <p className="mt-0.5 text-[12px] text-[#6e6e73]">多角色协同与服务引擎实时运行状态</p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleHeatmap}
            className="apple-ease inline-flex items-center gap-1 rounded-full border border-black/[0.08] bg-white px-3 py-1 text-[11.5px] font-medium text-[#424245] hover:bg-[#f5f5f7]"
          >
            {showHeatmap ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
            {showHeatmap ? "收起年度趋势" : "展开年度趋势"}
          </button>
          <button
            type="button"
            onClick={onRefresh}
            className="apple-ease inline-flex items-center gap-1 rounded-full border border-black/[0.08] bg-white px-3 py-1 text-[11.5px] font-medium text-[#424245] hover:bg-[#f5f5f7]"
          >
            <RefreshCw className="h-3 w-3" />
            刷新
          </button>
        </div>
      </div>

      <div className="flex flex-col items-stretch gap-4 px-5 py-5 lg:flex-row lg:items-center lg:gap-0">
        <div className="flex flex-1 flex-col gap-2.5 lg:max-w-[330px]">
          {agents.map((node) => (
            <AgentCard
              key={node.id}
              node={node}
              selected={selectedAgentId === node.id}
              onClick={() => onSelectAgent(selectedAgentId === node.id ? "all" : node.id)}
            />
          ))}
        </div>

        <FlowConnectorSvg
          direction="in"
          activeIndices={inActiveIndices}
          readyIndices={inReadyIndices}
        />

        <div
          className={`relative flex shrink-0 flex-col items-center justify-center rounded-[18px] border px-5 py-4 text-center lg:h-[116px] lg:w-[168px] ${
            isBusy
              ? "border-[#0071e3]/50 bg-[#0071e3]/[0.05] shadow-[0_0_0_4px_rgba(0,113,227,0.08)]"
              : "border-black/[0.1] bg-white shadow-[0_2px_10px_rgba(0,0,0,0.03)]"
          }`}
        >
          <span className="relative flex h-9 w-9 items-center justify-center">
            {isBusy && (
              <span className="absolute inline-flex h-full w-full animate-ping rounded-xl bg-[#0071e3]/25" />
            )}
            <span
              className={`relative flex h-9 w-9 items-center justify-center rounded-xl ${
                isBusy ? "bg-[#0071e3] text-white" : "bg-[#1d1d1f] text-white"
              }`}
            >
              {isBusy ? (
                <Activity className="h-4 w-4 animate-pulse" />
              ) : (
                <ShieldCheck className="h-4 w-4" />
              )}
            </span>
          </span>
          <div className="mt-2 text-[12.5px] font-semibold text-[#1d1d1f]">智能调度中枢</div>
          <div className="mt-0.5 max-w-[144px] truncate text-[11px] text-[#6e6e73]">{hubPhase}</div>
        </div>

        <FlowConnectorSvg
          direction="out"
          activeIndices={outActiveIndices}
          readyIndices={outReadyIndices}
        />

        <div className="flex flex-1 flex-col gap-2.5">
          {channels.map((ch) => (
            <ChannelCapsule key={ch.id} ch={ch} liveRun={liveRun} />
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4 border-t border-black/[0.05] bg-[#fbfbfd] px-5 py-3.5">
        <span className="inline-flex items-center gap-2 text-[12px] text-[#6e6e73]">
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              isBusy ? "animate-pulse bg-[#0071e3]" : "bg-[#34c759]"
            }`}
          />
          {isBusy
            ? `正在执行 · ${hubPhase}${liveRun?.promptPreview ? ` · ${liveRun.promptPreview}` : ""}`
            : "全部链路就绪"}
        </span>

        <div className="apple-num flex items-center gap-6">
          <div className="text-right">
            <div className="text-[17px] font-semibold text-[#1d1d1f]">{summary.totalRuns}</div>
            <div className="text-[10.5px] text-[#86868b]">近期调用</div>
          </div>
          <div className="text-right">
            <div className="text-[17px] font-semibold text-[#1d1d1f]">
              {formatCompact(summary.todayTokens)}
            </div>
            <div className="text-[10.5px] text-[#86868b]">今日 Token</div>
          </div>
          <div className="text-right">
            <div className="text-[17px] font-semibold text-[#1d1d1f]">
              {formatDuration(summary.avgDurationMs)}
            </div>
            <div className="text-[10.5px] text-[#86868b]">平均响应</div>
          </div>
          <div className="text-right">
            <div
              className={`text-[17px] font-semibold ${
                summary.errorRuns > 0 ? "text-[#d70015]" : "text-[#1d1d1f]"
              }`}
            >
              {summary.errorRuns}
            </div>
            <div className="text-[10.5px] text-[#86868b]">运行异常</div>
          </div>
        </div>
      </div>
    </section>
  );
}
