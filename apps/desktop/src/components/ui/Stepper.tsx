import { motion, useReducedMotion } from "motion/react";

export interface StepperNode {
  key: string;
  label: string;
  done: boolean;
  optional?: boolean;
}

interface StepperProps {
  steps: StepperNode[];
  activeKey?: string;
  onSelect?: (key: string) => void;
}

function AnimatedCheck() {
  const reduced = useReducedMotion();
  return (
    <svg viewBox="0 0 16 16" fill="none" className="h-3.5 w-3.5" aria-hidden="true">
      <motion.path
        d="M3.5 8.5L6.5 11.5L12.5 4.5"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={reduced ? { pathLength: 1 } : { pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
      />
    </svg>
  );
}

function circleStyle(done: boolean, current: boolean): string {
  if (done) return "bg-[#15803d] text-white border-[#15803d]";
  if (current)
    return "bg-accent-bg text-white border-accent shadow-[0_0_0_3px_rgba(59,91,219,0.14)]";
  return "bg-card text-secondary border-border";
}

function labelStyle(done: boolean, current: boolean): string {
  if (done) return "font-medium text-success";
  if (current) return "font-semibold text-primary";
  return "text-secondary group-hover:text-primary";
}

function StepNodeItem({
  step,
  index,
  isCurrent,
  isLast,
  reduced,
  onSelect,
}: {
  step: StepperNode;
  index: number;
  isCurrent: boolean;
  isLast: boolean;
  reduced: boolean;
  onSelect: ((key: string) => void) | undefined;
}) {
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2 last:flex-none">
      <button
        type="button"
        onClick={() => onSelect?.(step.key)}
        className="group inline-flex min-w-0 cursor-pointer items-center gap-2 text-left"
      >
        <motion.span
          animate={{ scale: reduced || step.done || isCurrent ? 1 : 0.94 }}
          transition={{ type: "spring", stiffness: 360, damping: 24 }}
          className={`tabular-nums flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold transition-colors ${circleStyle(step.done, isCurrent)}`}
        >
          {step.done ? <AnimatedCheck /> : index + 1}
        </motion.span>
        <span
          className={`truncate text-[12px] transition-colors ${labelStyle(step.done, isCurrent)}`}
        >
          {step.label}
        </span>
      </button>

      {!isLast && (
        <div className="relative h-[2px] flex-1 overflow-hidden rounded-full bg-border">
          <motion.div
            className="absolute inset-0 origin-left bg-[#15803d]"
            initial={false}
            animate={{ scaleX: step.done ? 1 : 0 }}
            transition={{ duration: reduced ? 0 : 0.35, ease: [0.22, 1, 0.36, 1] }}
          />
        </div>
      )}
    </div>
  );
}

export function Stepper({ steps, activeKey, onSelect }: StepperProps) {
  const reduced = Boolean(useReducedMotion());
  const firstPendingIdx = steps.findIndex((s) => !s.done);

  return (
    <div className="flex items-center gap-2">
      {steps.map((step, idx) => (
        <StepNodeItem
          key={step.key}
          step={step}
          index={idx}
          isCurrent={activeKey ? step.key === activeKey : idx === firstPendingIdx}
          isLast={idx === steps.length - 1}
          reduced={reduced}
          onSelect={onSelect}
        />
      ))}
    </div>
  );
}
