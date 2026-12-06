import { Check, ChevronDown, Loader2, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { DiscoveredModel } from "../../types/settings";

interface Props {
  models: DiscoveredModel[];
  value: string;
  busy?: boolean;
  disabled?: boolean;
  placeholder?: string;
  onSelect: (modelId: string) => void;
}

export function ModelCombobox({
  models,
  value,
  busy = false,
  disabled = false,
  placeholder = "选择模型…",
  onSelect,
}: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlightIdx, setHighlightIdx] = useState(0);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return models;
    return models.filter(
      (m) => m.id.toLowerCase().includes(q) || (m.ownedBy ?? "").toLowerCase().includes(q),
    );
  }, [models, query]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setHighlightIdx(0);
    setTimeout(() => searchRef.current?.focus(), 0);
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [open]);

  const safeIdx = filtered.length > 0 ? Math.min(highlightIdx, filtered.length - 1) : 0;

  const commit = (id: string) => {
    setOpen(false);
    if (id !== value) onSelect(id);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightIdx((i) => (filtered.length > 0 ? (i + 1) % filtered.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightIdx((i) =>
        filtered.length > 0 ? (i - 1 + filtered.length) % filtered.length : 0,
      );
    } else if (e.key === "Enter" && filtered[safeIdx]) {
      e.preventDefault();
      commit(filtered[safeIdx].id);
    }
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        disabled={disabled || busy || models.length === 0}
        onClick={() => setOpen((v) => !v)}
        className="apple-ease flex w-full items-center justify-between gap-2 rounded-xl border border-black/[0.1] bg-white px-3 py-1.5 text-left text-[12px] font-medium text-[#1d1d1f] shadow-[0_1px_2px_rgba(0,0,0,0.03)] hover:border-[#0071e3]/50 disabled:opacity-50"
      >
        <span className="truncate">{value || placeholder}</span>
        {busy ? (
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#0071e3]" />
        ) : (
          <ChevronDown
            className={`h-3.5 w-3.5 shrink-0 text-[#86868b] transition-transform ${
              open ? "rotate-180" : ""
            }`}
          />
        )}
      </button>

      {open && (
        <div className="apple-enter absolute right-0 left-0 z-40 mt-1.5 overflow-hidden rounded-2xl border border-black/[0.1] bg-white shadow-[0_12px_36px_rgba(0,0,0,0.14)]">
          <div className="flex items-center gap-2 border-b border-black/[0.06] bg-[#fbfbfd] px-3 py-2">
            <Search className="h-3.5 w-3.5 shrink-0 text-[#86868b]" />
            <input
              ref={searchRef}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setHighlightIdx(0);
              }}
              onKeyDown={handleKeyDown}
              placeholder={`搜索 ${models.length} 个模型（支持 ↑↓ 回车切换）…`}
              className="w-full bg-transparent text-[12px] text-[#1d1d1f] outline-none placeholder:text-[#86868b]"
            />
          </div>
          <div className="max-h-[260px] overflow-y-auto p-1">
            {filtered.length === 0 ? (
              <div className="px-3 py-6 text-center text-[11.5px] text-[#86868b]">
                未找到匹配的模型
              </div>
            ) : (
              filtered.map((m, idx) => {
                const isSelected = m.id === value;
                const isHighlighted = idx === safeIdx;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onMouseEnter={() => setHighlightIdx(idx)}
                    onClick={() => commit(m.id)}
                    className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-[12px] ${
                      isHighlighted ? "bg-[#0071e3]/[0.09] text-[#1d1d1f]" : "text-[#424245]"
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Check
                        className={`h-3.5 w-3.5 shrink-0 ${
                          isSelected ? "text-[#0071e3] opacity-100" : "opacity-0"
                        }`}
                      />
                      <span
                        className={`truncate ${isSelected ? "font-semibold text-[#0071e3]" : ""}`}
                      >
                        {m.id}
                      </span>
                    </span>
                    {m.ownedBy && (
                      <span className="shrink-0 rounded-full bg-black/[0.05] px-2 py-0.5 text-[10px] text-[#86868b]">
                        {m.ownedBy}
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
