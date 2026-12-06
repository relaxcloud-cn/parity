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
        className="transition-colors flex w-full items-center justify-between gap-3 rounded-2xl border border-border bg-muted px-3.5 py-2.5 text-left hover:bg-muted"
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-card text-success shadow-[0_1px_2px_rgba(0,0,0,0.06)]">
            <ShieldCheck className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0">
            <div className="text-[12px] font-medium text-primary">可信开票平台白名单</div>
            <div className="truncate text-[11px] text-secondary">
              已启用 {builtinActive.length} 个内置主流平台
              {customDomains.length > 0
                ? ` · ${customDomains.length} 个自定义域名`
                : " · 自动拦截非可信下载链接"}
            </div>
          </div>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-secondary">
          {expanded ? "收起" : "管理"}
          <ChevronDown
            className={`h-3.5 w-3.5 transition-transform duration-200 ${expanded ? "rotate-180" : ""}`}
          />
        </span>
      </button>

      {expanded && (
        <div className="mt-2.5 space-y-3.5 rounded-2xl border border-border bg-muted p-4">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-[11.5px] font-semibold text-primary">内置平台保护</span>
                <span className="inline-flex items-center gap-1 rounded-full bg-success-muted px-2 py-0.5 text-[10px] font-medium text-success">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#16a34a]" />
                  {builtinActive.length} / {defaultDomains.length}
                </span>
              </div>
              <div className="flex items-center gap-2.5">
                {missingCount > 0 && (
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={mergeDefaults}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-accent hover:underline disabled:opacity-40"
                  >
                    <RotateCcw className="h-3 w-3" />
                    恢复全部默认（+{missingCount}）
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowBuiltinRaw((v) => !v)}
                  className="text-[11px] font-medium text-secondary hover:text-primary"
                >
                  {showBuiltinRaw ? "隐藏明细" : "查看域名明细"}
                </button>
              </div>
            </div>

            <div className="mt-2.5 grid grid-cols-1 gap-1.5 sm:grid-cols-3">
              {BUILTIN_GROUPS.map((g) => (
                <div key={g.label} className="rounded-xl border border-border bg-card px-3 py-2">
                  <div className="text-[10.5px] font-semibold text-secondary">{g.label}</div>
                  <div className="mt-0.5 text-[11.5px] leading-snug text-secondary">
                    {g.platforms}
                  </div>
                </div>
              ))}
            </div>

            {showBuiltinRaw && (
              <div className="mt-2.5 flex flex-wrap gap-1.5 rounded-xl bg-muted/60 p-2.5">
                {builtinActive.map((domain) => (
                  <span
                    key={domain}
                    className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2 py-0.5 font-mono text-[10.5px] text-secondary"
                  >
                    {domain}
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => removeDomain(domain)}
                      className="text-[#a1a1a6] hover:text-error disabled:opacity-40"
                      aria-label={`移除 ${domain}`}
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="border-t border-border pt-3">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[11.5px] font-semibold text-primary">自定义补充域名</span>
              <span className="text-[10.5px] text-secondary">遇到小众开票平台时可按需补充</span>
            </div>

            {customDomains.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {customDomains.map((domain) => (
                  <span
                    key={domain}
                    className="inline-flex items-center gap-1.5 rounded-full border border-accent bg-accent-bg/[0.06] px-2.5 py-0.5 font-mono text-[11px] text-accent"
                  >
                    <Globe className="h-3 w-3 opacity-70" />
                    {domain}
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => removeDomain(domain)}
                      className="rounded-full p-0.5 text-accent/60 hover:bg-accent-muted hover:text-error disabled:opacity-40"
                      aria-label={`移除 ${domain}`}
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <div className="mt-2.5 flex items-center gap-1.5 rounded-full border border-border bg-card p-1 pl-3 shadow-[0_1px_2px_rgba(0,0,0,0.03)] focus-within:border-accent focus-within:ring-2 focus-within:ring-[#3b5bdb]/10">
              <Globe className="h-3.5 w-3.5 shrink-0 text-secondary" />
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
                className="min-w-0 flex-1 bg-transparent text-[12px] text-primary outline-none placeholder:text-[#a1a1a6]"
              />
              <button
                type="button"
                disabled={disabled || !draft.trim()}
                onClick={addDraft}
                className="transition-opacity inline-flex shrink-0 items-center gap-1 rounded-full bg-accent-bg px-3 py-1 text-[11px] font-medium text-on-accent hover:opacity-90 disabled:bg-muted disabled:text-secondary"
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
