import { Check, ChevronDown, Loader2, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useFloatingAnchor } from "../../hooks/useFloatingAnchor";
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
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const anchor = useFloatingAnchor(triggerRef, open, 320);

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
      const target = e.target as Node;
      if (!rootRef.current?.contains(target) && !menuRef.current?.contains(target)) {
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
        ref={triggerRef}
        type="button"
        disabled={disabled || busy || models.length === 0}
        onClick={() => setOpen((v) => !v)}
        className="transition-colors flex w-full items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2 text-left text-[12.5px] font-medium text-primary hover:border-accent disabled:opacity-50"
      >
        <span className="truncate">{value || placeholder}</span>
        {busy ? (
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-accent" />
        ) : (
          <ChevronDown
            className={`h-3.5 w-3.5 shrink-0 text-secondary transition-transform ${
              open ? "rotate-180" : ""
            }`}
          />
        )}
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
                onChange={(e) => {
                  setQuery(e.target.value);
                  setHighlightIdx(0);
                }}
                onKeyDown={handleKeyDown}
                placeholder={`搜索 ${models.length} 个模型（支持 ↑↓ 回车切换）…`}
                className="w-full bg-transparent text-[12px] text-primary outline-none placeholder:text-secondary"
              />
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-1">
              {filtered.length === 0 ? (
                <div className="px-3 py-6 text-center text-[11.5px] text-secondary">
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
                        isHighlighted ? "bg-accent-muted text-primary" : "text-secondary"
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <Check
                          className={`h-3.5 w-3.5 shrink-0 ${
                            isSelected ? "text-accent opacity-100" : "opacity-0"
                          }`}
                        />
                        <span
                          className={`truncate ${isSelected ? "font-semibold text-accent" : ""}`}
                        >
                          {m.id}
                        </span>
                      </span>
                      {m.ownedBy && (
                        <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] text-secondary">
                          {m.ownedBy}
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
