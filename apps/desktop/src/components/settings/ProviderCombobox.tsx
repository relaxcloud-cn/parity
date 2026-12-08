import { Check, ChevronDown, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useFloatingAnchor } from "../../hooks/useFloatingAnchor";
import {
  CUSTOM_PROVIDER_PRESET,
  LLM_PROVIDER_PRESETS,
  type LlmProviderPreset,
  PROVIDER_CATEGORIES,
} from "../../lib/llmProviders";
import type { DiscoveredGateway } from "../../types/settings";
import { ProviderIcon } from "./ProviderIcon";

interface ProviderOption {
  key: string;
  iconId: string;
  group: string;
  label: string;
  hint: string;
  searchText: string;
  gateway?: DiscoveredGateway;
  preset?: LlmProviderPreset;
}

interface ProviderComboboxProps {
  gateways: DiscoveredGateway[];
  selectedKey: string;
  disabled?: boolean;
  onSelectGateway: (gw: DiscoveredGateway) => void;
  onSelectPreset: (preset: LlmProviderPreset) => void;
}

function normBase(url: string): string {
  return url.trim().toLowerCase().replace(/\/+$/, "").replace("://localhost:", "://127.0.0.1:");
}

function extractHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
}

function buildOptions(gateways: DiscoveredGateway[]): ProviderOption[] {
  const options: ProviderOption[] = [];
  const gatewayBases = new Set(gateways.map((g) => normBase(g.apiBase)));

  for (const gw of gateways) {
    options.push({
      key: `gw:${gw.id}`,
      iconId: gw.id,
      group: "本机已检测",
      label: gw.name,
      hint: `${gw.models.length} 个模型`,
      searchText: `${gw.name} ${gw.id} ${gw.apiBase} local gateway`.toLowerCase(),
      gateway: gw,
    });
  }

  for (const cat of PROVIDER_CATEGORIES) {
    if (cat.id === "custom") {
      options.push({
        key: "preset:custom",
        iconId: "custom",
        group: "自定义",
        label: CUSTOM_PROVIDER_PRESET.name,
        hint: "任意接口",
        searchText: "自定义 custom openai 兼容".toLowerCase(),
        preset: CUSTOM_PROVIDER_PRESET,
      });
      continue;
    }
    const items = LLM_PROVIDER_PRESETS.filter(
      (p) => p.category === cat.id && !gatewayBases.has(normBase(p.apiBase)),
    );
    for (const preset of items) {
      options.push({
        key: `preset:${preset.id}`,
        iconId: preset.id,
        group: cat.label,
        label: preset.name,
        hint: extractHost(preset.apiBase),
        searchText: `${preset.name} ${preset.id} ${preset.apiBase} ${cat.label}`.toLowerCase(),
        preset,
      });
    }
  }
  return options;
}

export function ProviderCombobox({
  gateways,
  selectedKey,
  disabled = false,
  onSelectGateway,
  onSelectPreset,
}: ProviderComboboxProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const anchor = useFloatingAnchor(triggerRef, open, 340);

  const allOptions = useMemo(() => buildOptions(gateways), [gateways]);
  const selected = allOptions.find((o) => o.key === selectedKey) ?? allOptions[0];

  const grouped = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = q ? allOptions.filter((o) => o.searchText.includes(q)) : allOptions;
    const map = new Map<string, ProviderOption[]>();
    for (const opt of filtered) {
      const list = map.get(opt.group) ?? [];
      list.push(opt);
      map.set(opt.group, list);
    }
    return Array.from(map.entries());
  }, [allOptions, query]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setTimeout(() => searchRef.current?.focus(), 0);
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!rootRef.current?.contains(target) && !menuRef.current?.contains(target)) {
        setOpen(false);
      }
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [open]);

  const handleChoose = (opt: ProviderOption) => {
    setOpen(false);
    if (opt.gateway) {
      onSelectGateway(opt.gateway);
    } else if (opt.preset) {
      onSelectPreset(opt.preset);
    }
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        className="transition-colors flex w-full items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2 text-left text-[12.5px] font-medium text-primary hover:border-accent disabled:opacity-50"
      >
        <span className="flex min-w-0 items-center gap-2">
          {selected && <ProviderIcon id={selected.iconId} />}
          <span className="truncate">{selected?.label ?? "选择服务商…"}</span>
          {selected?.gateway?.version && (
            <span className="tabular-nums shrink-0 rounded-full border border-border bg-muted px-2 py-0.5 text-[10.5px] font-normal text-secondary">
              v{selected.gateway.version}
            </span>
          )}
          {selected?.hint && (
            <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10.5px] font-normal text-secondary">
              {selected.hint}
            </span>
          )}
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-secondary transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open &&
        anchor &&
        createPortal(
          <div
            ref={menuRef}
            style={{
              position: "fixed",
              top: anchor.top,
              left: anchor.left,
              width: anchor.width,
              maxHeight: anchor.maxHeight,
            }}
            className="z-50 flex flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-[0_12px_36px_rgba(0,0,0,0.22)]"
          >
            <div className="flex shrink-0 items-center gap-2 border-b border-border bg-muted px-3 py-2">
              <Search className="h-3.5 w-3.5 shrink-0 text-secondary" />
              <input
                ref={searchRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setOpen(false);
                }}
                placeholder="搜索服务商（如 DeepSeek、OpenAI、通义千问、OpenRouter…）"
                className="w-full bg-transparent text-[12px] text-primary outline-none placeholder:text-secondary"
              />
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
              {grouped.length === 0 ? (
                <div className="px-3 py-6 text-center text-[11.5px] text-secondary">
                  未找到匹配的服务商
                </div>
              ) : (
                grouped.map(([groupName, items]) => (
                  <div key={groupName} className="mb-1.5 last:mb-0">
                    <div className="px-2.5 py-1 text-[10.5px] font-medium text-secondary">
                      {groupName}
                    </div>
                    {items.map((opt) => {
                      const isSelected = opt.key === selectedKey;
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          onClick={() => handleChoose(opt)}
                          className={`transition-colors flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-[12px] ${
                            isSelected
                              ? "bg-accent-muted font-semibold text-primary"
                              : "text-primary hover:bg-muted"
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <Check
                              className={`h-3.5 w-3.5 shrink-0 ${
                                isSelected ? "text-accent opacity-100" : "opacity-0"
                              }`}
                            />
                            <ProviderIcon id={opt.iconId} size="sm" />
                            <span className="truncate">{opt.label}</span>
                          </span>
                          {opt.hint && (
                            <span className="shrink-0 text-[10.5px] font-normal text-secondary">
                              {opt.hint}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                ))
              )}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
