import { BarChart3, PieChart } from "lucide-react";
import { useState } from "react";
import type {
  CategoryBreakdownDto,
  LedgerStatsPayload,
  MonthlyTrendPointDto,
  RankItemDto,
} from "../../types/ledgerStats";

interface Props {
  stats: LedgerStatsPayload;
  selectedMonth: string | null;
  onSelectMonth: (month: string | null) => void;
}

type BreakdownTab = "category" | "project" | "vendor";

const CATEGORY_COLOR: Record<string, string> = {
  daily: "bg-[#0071e3]",
  travel: "bg-[#34c759]",
  entertainment: "bg-[#ff9500]",
  other: "bg-[#8e8e93]",
};

function formatCompactYuan(cents: number): string {
  const yuan = cents / 100;
  if (yuan >= 10_000) return `${(yuan / 10_000).toFixed(1)}w`;
  if (yuan >= 1_000) return `${(yuan / 1_000).toFixed(1)}k`;
  return yuan.toFixed(0);
}

function TrendBarColumn({
  point,
  maxCents,
  isSelected,
  dimmed,
  onToggle,
}: {
  point: MonthlyTrendPointDto;
  maxCents: number;
  isSelected: boolean;
  dimmed: boolean;
  onToggle: () => void;
}) {
  const totalPct = maxCents > 0 ? Math.max((point.totalCents / maxCents) * 100, 6) : 0;
  const inFlightPct =
    point.totalCents > 0 ? Math.round((point.inFlightCents / point.totalCents) * 100) : 0;
  const inFlightNote =
    point.inFlightCount > 0 ? `，审批中 ${point.inFlightCount} 笔 ¥${point.inFlightYuan}` : "";
  const tooltip = `${point.month} · 合计 ¥${point.totalYuan}（已报销 ${point.approvedCount} 笔 ¥${point.approvedYuan}${inFlightNote}）`;

  return (
    <button
      type="button"
      onClick={onToggle}
      title={tooltip}
      className={`group flex h-full flex-1 flex-col items-center justify-end gap-1.5 transition-opacity ${
        dimmed ? "opacity-45 hover:opacity-85" : "opacity-100"
      }`}
    >
      <span className="apple-num text-[10px] font-medium text-[#6e6e73] group-hover:text-[#1d1d1f]">
        {formatCompactYuan(point.totalCents)}
      </span>
      <div className="flex w-full max-w-[34px] flex-1 items-end">
        <div
          style={{ height: `${totalPct}%` }}
          className={`flex w-full flex-col overflow-hidden rounded-t-lg transition-all ${
            isSelected ? "ring-2 ring-[#0071e3]/45 ring-offset-1" : ""
          }`}
        >
          {inFlightPct > 0 && (
            <div style={{ height: `${inFlightPct}%` }} className="w-full bg-[#ff9500]/85" />
          )}
          <div
            className={`w-full flex-1 ${
              isSelected ? "bg-[#0071e3]" : "bg-[#0071e3]/80 group-hover:bg-[#0071e3]"
            }`}
          />
        </div>
      </div>
      <span
        className={`apple-num text-[10.5px] ${
          isSelected ? "font-semibold text-[#0071e3]" : "text-[#86868b]"
        }`}
      >
        {point.label}
      </span>
    </button>
  );
}

function MonthlyTrendCard({
  points,
  selectedMonth,
  onSelectMonth,
}: {
  points: MonthlyTrendPointDto[];
  selectedMonth: string | null;
  onSelectMonth: (month: string | null) => void;
}) {
  const maxCents = points.reduce((m, p) => Math.max(m, p.totalCents), 0);

  return (
    <section className="apple-surface flex flex-col justify-between rounded-[20px] p-4 lg:col-span-7">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#0071e3]/10 text-[#0071e3]">
            <BarChart3 className="h-3.5 w-3.5" />
          </span>
          <div>
            <h3 className="text-[13px] font-semibold tracking-[-0.01em] text-[#1d1d1f]">
              月度报销趋势
            </h3>
            <p className="text-[11px] text-[#86868b]">点击柱形可下钻查看单月明细与结构</p>
          </div>
        </div>
        <div className="flex items-center gap-3 text-[10.5px] text-[#6e6e73]">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-xs bg-[#0071e3]" />
            已报销
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-xs bg-[#ff9500]" />
            审批中
          </span>
        </div>
      </div>

      {points.length === 0 ? (
        <div className="my-8 text-center text-[12px] text-[#86868b]">
          暂无月度台账趋势数据，提交或同步报销记录后将自动生成。
        </div>
      ) : (
        <div className="mt-4 flex h-[156px] items-end gap-2 pt-4">
          {points.map((p) => {
            const isSelected = selectedMonth === p.month;
            return (
              <TrendBarColumn
                key={p.month}
                point={p}
                maxCents={maxCents}
                isSelected={isSelected}
                dimmed={Boolean(selectedMonth) && !isSelected}
                onToggle={() => onSelectMonth(isSelected ? null : p.month)}
              />
            );
          })}
        </div>
      )}
    </section>
  );
}

function BreakdownBarRow({
  label,
  amountYuan,
  count,
  sharePct,
  shareRatio,
  barClass,
}: {
  label: string;
  amountYuan: string;
  count: number;
  sharePct: string;
  shareRatio: number;
  barClass: string;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between gap-2 text-[11.5px]">
        <span className="truncate font-medium text-[#1d1d1f]" title={label}>
          {label}
        </span>
        <span className="apple-num shrink-0 text-[#424245]">
          <strong className="font-semibold text-[#1d1d1f]">¥{amountYuan}</strong>
          <span className="ml-1.5 text-[10.5px] text-[#86868b]">
            {count}笔 · {sharePct}
          </span>
        </span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-black/[0.06]">
        <div
          style={{ width: `${Math.max(Math.round(shareRatio * 100), 3)}%` }}
          className={`h-full rounded-full ${barClass}`}
        />
      </div>
    </div>
  );
}

function BreakdownList({
  tab,
  categories,
  projects,
  vendors,
}: {
  tab: BreakdownTab;
  categories: CategoryBreakdownDto[];
  projects: RankItemDto[];
  vendors: RankItemDto[];
}) {
  if (tab === "category") {
    if (categories.length === 0) {
      return (
        <p className="py-8 text-center text-[12px] text-[#86868b]">当前账期暂无已报销分类记录</p>
      );
    }
    return (
      <div className="space-y-2.5">
        {categories.map((c) => (
          <BreakdownBarRow
            key={c.key}
            label={c.label}
            amountYuan={c.amountYuan}
            count={c.count}
            sharePct={c.sharePct}
            shareRatio={c.shareRatio}
            barClass={CATEGORY_COLOR[c.key] ?? "bg-[#0071e3]"}
          />
        ))}
      </div>
    );
  }

  const list = tab === "project" ? projects : vendors;
  if (list.length === 0) {
    return (
      <p className="py-8 text-center text-[12px] text-[#86868b]">
        {tab === "project" ? "当前账期暂无归属项目记录" : "当前账期暂无销方统计记录"}
      </p>
    );
  }
  return (
    <div className="space-y-2.5">
      {list.slice(0, 5).map((item) => (
        <BreakdownBarRow
          key={item.name}
          label={item.name}
          amountYuan={item.amountYuan}
          count={item.count}
          sharePct={item.sharePct}
          shareRatio={item.shareRatio}
          barClass={tab === "project" ? "bg-[#34c759]" : "bg-[#0071e3]"}
        />
      ))}
    </div>
  );
}

export function LedgerAnalyticsPanel({ stats, selectedMonth, onSelectMonth }: Props) {
  const [tab, setTab] = useState<BreakdownTab>("category");

  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
      <MonthlyTrendCard
        points={stats.monthlyTrend}
        selectedMonth={selectedMonth}
        onSelectMonth={onSelectMonth}
      />

      <section className="apple-surface flex flex-col justify-between rounded-[20px] p-4 lg:col-span-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#34c759]/12 text-[#1d7a36]">
              <PieChart className="h-3.5 w-3.5" />
            </span>
            <h3 className="text-[13px] font-semibold tracking-[-0.01em] text-[#1d1d1f]">
              费用结构分布
            </h3>
          </div>

          <div className="flex rounded-full bg-black/[0.05] p-0.5 text-[10.5px]">
            {(
              [
                { key: "category", label: "费用类型" },
                { key: "project", label: "按项目" },
                { key: "vendor", label: "高频销方" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setTab(opt.key)}
                className={`apple-ease rounded-full px-2.5 py-0.5 font-medium ${
                  tab === opt.key
                    ? "bg-white text-[#1d1d1f] shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
                    : "text-[#6e6e73]"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-3.5 flex-1">
          <BreakdownList
            tab={tab}
            categories={stats.categoryBreakdown}
            projects={stats.topProjects}
            vendors={stats.topVendors}
          />
        </div>
      </section>
    </div>
  );
}
