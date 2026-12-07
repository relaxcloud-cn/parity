import { useCallback, useEffect, useRef, useState } from "react";
import { AgentStreamPane } from "./AgentStreamPane";
import { SourcesPane } from "./SourcesPane";
import { StudioPane } from "./StudioPane";

const STORAGE_KEY = "invoice_agent_workbench_split_v1";
const DEFAULT_LEFT = 29;
const DEFAULT_RIGHT = 28;
const EXPANDED_RIGHT = 46;
const MIN_LEFT = 18;
const MAX_LEFT = 38;
const MIN_RIGHT = 22;
const MAX_RIGHT = 56;
const MIN_CENTER = 26;

interface SplitState {
  left: number;
  right: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function readStoredSplit(): SplitState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { left: DEFAULT_LEFT, right: DEFAULT_RIGHT };
    const parsed = JSON.parse(raw) as Partial<SplitState>;
    const left = clamp(Number(parsed.left) || DEFAULT_LEFT, MIN_LEFT, MAX_LEFT);
    const right = clamp(
      Number(parsed.right) || DEFAULT_RIGHT,
      MIN_RIGHT,
      Math.min(MAX_RIGHT, 100 - left - MIN_CENTER),
    );
    return { left, right };
  } catch {
    return { left: DEFAULT_LEFT, right: DEFAULT_RIGHT };
  }
}

function saveSplit(split: SplitState) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(split));
  } catch {
    // ignore storage errors
  }
}

function SplitHandle({
  side,
  active,
  onStartDrag,
  onReset,
}: {
  side: "left" | "right";
  active: boolean;
  onStartDrag: (e: React.PointerEvent<HTMLButtonElement>) => void;
  onReset: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={side === "left" ? "调整左侧票据清单宽度" : "调整右侧工作区宽度"}
      title="拖拽调整宽度 · 双击还原默认比例"
      onPointerDown={onStartDrag}
      onDoubleClick={onReset}
      className="no-print group relative flex w-3 shrink-0 cursor-col-resize items-center justify-center border-0 bg-transparent p-0 outline-none select-none"
    >
      <span
        className={`h-full w-[2px] rounded-full transition-colors ${
          active
            ? "bg-[var(--color-accent)]"
            : "bg-transparent group-hover:bg-[var(--color-accent)]/60 group-focus-visible:bg-[var(--color-accent)]"
        }`}
      />
    </button>
  );
}

export function WorkbenchSplitLayout() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const lastCompactRightRef = useRef(DEFAULT_RIGHT);
  const [split, setSplit] = useState<SplitState>(readStoredSplit);
  const [dragging, setDragging] = useState<"left" | "right" | null>(null);

  useEffect(() => {
    saveSplit(split);
  }, [split]);

  const startDrag = useCallback(
    (side: "left" | "right") => (e: React.PointerEvent<HTMLButtonElement>) => {
      const container = containerRef.current;
      if (!container) return;
      e.preventDefault();
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) return;

      setDragging(side);
      const prevCursor = document.body.style.cursor;
      const prevSelect = document.body.style.userSelect;
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";

      const onMove = (ev: PointerEvent) => {
        const pct = ((ev.clientX - rect.left) / rect.width) * 100;
        setSplit((prev) => {
          if (side === "left") {
            const maxL = Math.min(MAX_LEFT, 100 - prev.right - MIN_CENTER);
            return { left: clamp(pct, MIN_LEFT, maxL), right: prev.right };
          }
          const rightPct = 100 - pct;
          const maxR = Math.min(MAX_RIGHT, 100 - prev.left - MIN_CENTER);
          return { left: prev.left, right: clamp(rightPct, MIN_RIGHT, maxR) };
        });
      };

      const onUp = () => {
        setDragging(null);
        document.body.style.cursor = prevCursor;
        document.body.style.userSelect = prevSelect;
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onUp);
      };

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
    },
    [],
  );

  const resetSplit = useCallback(() => {
    setSplit({ left: DEFAULT_LEFT, right: DEFAULT_RIGHT });
  }, []);

  const isRightExpanded = split.right >= 42;
  const toggleRightExpand = useCallback(() => {
    setSplit((prev) => {
      if (prev.right >= 42) {
        const targetRight = clamp(lastCompactRightRef.current, MIN_RIGHT, 38);
        return { left: prev.left, right: targetRight };
      }
      lastCompactRightRef.current = prev.right;
      const targetRight = EXPANDED_RIGHT;
      const nextLeft = Math.min(prev.left, 100 - targetRight - MIN_CENTER);
      return { left: Math.max(MIN_LEFT, nextLeft), right: targetRight };
    });
  }, []);

  const centerPct = Math.max(MIN_CENTER, 100 - split.left - split.right);

  return (
    <div ref={containerRef} className="print-reset flex h-full w-full overflow-hidden">
      <div className="no-print h-full min-w-0 shrink-0" style={{ width: `${split.left}%` }}>
        <SourcesPane />
      </div>

      <SplitHandle
        side="left"
        active={dragging === "left"}
        onStartDrag={startDrag("left")}
        onReset={resetSplit}
      />

      <div className="no-print h-full min-w-0 flex-1" style={{ width: `${centerPct}%` }}>
        <AgentStreamPane />
      </div>

      <SplitHandle
        side="right"
        active={dragging === "right"}
        onStartDrag={startDrag("right")}
        onReset={resetSplit}
      />

      <div className="print-reset h-full min-w-0 shrink-0" style={{ width: `${split.right}%` }}>
        <StudioPane rightExpanded={isRightExpanded} onToggleRightExpand={toggleRightExpand} />
      </div>
    </div>
  );
}
