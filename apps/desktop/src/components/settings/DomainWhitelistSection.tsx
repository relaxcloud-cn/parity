import { ChevronDown, Globe, Plus, RotateCcw, ShieldCheck, X } from "lucide-react";
import { useMemo, useState } from "react";

interface DomainWhitelistSectionProps {
  domains: string[];
  defaultDomains: string[];
  disabled: boolean;
  onChange: (next: string[]) => void;
}

const BUILTIN_GROUPS: { label: string; platforms: string }[] = [
  { label: "税务开票", platforms: "诺诺 · 百望 · 航信 · 税务总局 · 用友 · 票易通" },
  { label: "铁路出行", platforms: "12306 · 滴滴 · 高德 · 曹操 · T3" },
  { label: "商旅电商", platforms: "携程 · 去哪儿 · 美团 · 京东 · 支付宝 · 微信" },
];

function normalizeDomain(raw: string): string {
  return (
    raw
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .split("/")[0]
      ?.split(":")[0] ?? ""
  );
}

export function DomainWhitelistSection({
  domains,
  defaultDomains,
  disabled,
  onChange,
}: DomainWhitelistSectionProps) {
  const [expanded, setExpanded] = useState(false);
  const [showBuiltinRaw, setShowBuiltinRaw] = useState(false);
  const [draft, setDraft] = useState("");

  const defaultSet = useMemo(() => new Set(defaultDomains), [defaultDomains]);
  const builtinActive = useMemo(
    () => domains.filter((d) => defaultSet.has(d)),
    [domains, defaultSet],
  );
  const customDomains = useMemo(
    () => domains.filter((d) => !defaultSet.has(d)),
    [domains, defaultSet],
  );
  const missingCount = defaultDomains.filter((d) => !domains.includes(d)).length;

  const addDraft = () => {
    const cleaned = normalizeDomain(draft);
    if (!cleaned || domains.includes(cleaned)) {
      setDraft("");
      return;
    }
    onChange([...domains, cleaned]);
    setDraft("");
  };

  const mergeDefaults = () => {
    onChange(Array.from(new Set([...defaultDomains, ...domains])));
  };

  const removeDomain = (target: string) => {
    onChange(domains.filter((d) => d !== target));
  };

  return (
    <div className="mt-4">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="apple-ease flex w-full items-center justify-between gap-3 rounded-2xl border border-black/[0.06] bg-[#f5f5f7]/60 px-3.5 py-2.5 text-left hover:bg-[#f5f5f7]"
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-white text-[#1d7a36] shadow-[0_1px_2px_rgba(0,0,0,0.06)]">
            <ShieldCheck className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0">
            <div className="text-[12px] font-medium text-[#1d1d1f]">可信开票平台白名单</div>
            <div className="truncate text-[11px] text-[#86868b]">
              已启用 {builtinActive.length} 个内置主流平台
              {customDomains.length > 0
                ? ` · ${customDomains.length} 个自定义域名`
                : " · 自动拦截非可信下载链接"}
            </div>
          </div>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-[#6e6e73]">
          {expanded ? "收起" : "管理"}
          <ChevronDown
            className={`h-3.5 w-3.5 transition-transform duration-200 ${expanded ? "rotate-180" : ""}`}
          />
        </span>
      </button>

      {expanded && (
        <div className="mt-2.5 space-y-3.5 rounded-2xl border border-black/[0.06] bg-[#fbfbfd] p-4">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-[11.5px] font-semibold text-[#1d1d1f]">内置平台保护</span>
                <span className="inline-flex items-center gap-1 rounded-full bg-[#34c759]/12 px-2 py-0.5 text-[10px] font-medium text-[#1d7a36]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#34c759]" />
                  {builtinActive.length} / {defaultDomains.length}
                </span>
              </div>
              <div className="flex items-center gap-2.5">
                {missingCount > 0 && (
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={mergeDefaults}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0071e3] hover:underline disabled:opacity-40"
                  >
                    <RotateCcw className="h-3 w-3" />
                    恢复全部默认（+{missingCount}）
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowBuiltinRaw((v) => !v)}
                  className="text-[11px] font-medium text-[#86868b] hover:text-[#1d1d1f]"
                >
                  {showBuiltinRaw ? "隐藏明细" : "查看域名明细"}
                </button>
              </div>
            </div>

            <div className="mt-2.5 grid grid-cols-1 gap-1.5 sm:grid-cols-3">
              {BUILTIN_GROUPS.map((g) => (
                <div
                  key={g.label}
                  className="rounded-xl border border-black/[0.05] bg-white px-3 py-2"
                >
                  <div className="text-[10.5px] font-semibold text-[#86868b]">{g.label}</div>
                  <div className="mt-0.5 text-[11.5px] leading-snug text-[#424245]">
                    {g.platforms}
                  </div>
                </div>
              ))}
            </div>

            {showBuiltinRaw && (
              <div className="mt-2.5 flex flex-wrap gap-1.5 rounded-xl bg-black/[0.03] p-2.5">
                {builtinActive.map((domain) => (
                  <span
                    key={domain}
                    className="inline-flex items-center gap-1 rounded-lg border border-black/[0.06] bg-white px-2 py-0.5 font-mono text-[10.5px] text-[#424245]"
                  >
                    {domain}
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => removeDomain(domain)}
                      className="text-[#a1a1a6] hover:text-[#d70015] disabled:opacity-40"
                      aria-label={`移除 ${domain}`}
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="border-t border-black/[0.05] pt-3">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[11.5px] font-semibold text-[#1d1d1f]">自定义补充域名</span>
              <span className="text-[10.5px] text-[#86868b]">遇到小众开票平台时可按需补充</span>
            </div>

            {customDomains.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {customDomains.map((domain) => (
                  <span
                    key={domain}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#0071e3]/20 bg-[#0071e3]/[0.06] px-2.5 py-0.5 font-mono text-[11px] text-[#0055b3]"
                  >
                    <Globe className="h-3 w-3 opacity-70" />
                    {domain}
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => removeDomain(domain)}
                      className="rounded-full p-0.5 text-[#0055b3]/60 hover:bg-[#0071e3]/15 hover:text-[#d70015] disabled:opacity-40"
                      aria-label={`移除 ${domain}`}
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <div className="mt-2.5 flex items-center gap-1.5 rounded-full border border-black/[0.09] bg-white p-1 pl-3 shadow-[0_1px_2px_rgba(0,0,0,0.03)] focus-within:border-[#0071e3]/50 focus-within:ring-2 focus-within:ring-[#0071e3]/10">
              <Globe className="h-3.5 w-3.5 shrink-0 text-[#86868b]" />
              <input
                type="text"
                value={draft}
                disabled={disabled}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addDraft();
                  }
                }}
                placeholder="输入平台域名，例如 fapiao.example.cn"
                className="min-w-0 flex-1 bg-transparent text-[12px] text-[#1d1d1f] outline-none placeholder:text-[#a1a1a6]"
              />
              <button
                type="button"
                disabled={disabled || !draft.trim()}
                onClick={addDraft}
                className="apple-ease inline-flex shrink-0 items-center gap-1 rounded-full bg-[#1d1d1f] px-3 py-1 text-[11px] font-medium text-white hover:bg-[#3a3a3c] disabled:bg-black/[0.08] disabled:text-[#86868b]"
              >
                <Plus className="h-3 w-3" />
                添加
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
