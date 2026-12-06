import { animate, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";

interface CountUpProps {
  value: number | string;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  duration?: number;
  formatter?: (val: number) => string;
  className?: string;
}

function parseNumeric(value: number | string): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  const cleaned = value.replace(/[^0-9.-]/g, "");
  const parsed = Number.parseFloat(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatDefault(val: number, decimals: number): string {
  return val.toFixed(decimals);
}

export function CountUp({
  value,
  decimals = 0,
  prefix = "",
  suffix = "",
  duration = 0.55,
  formatter,
  className,
}: CountUpProps) {
  const reduced = useReducedMotion();
  const target = parseNumeric(value);
  const [display, setDisplay] = useState(target);
  const currentRef = useRef(target);

  useEffect(() => {
    if (reduced || Math.abs(currentRef.current - target) < 0.0001) {
      currentRef.current = target;
      setDisplay(target);
      return;
    }

    const controls = animate(currentRef.current, target, {
      duration,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (latest) => {
        currentRef.current = latest;
        setDisplay(latest);
      },
      onComplete: () => {
        currentRef.current = target;
        setDisplay(target);
      },
    });

    return () => controls.stop();
  }, [target, duration, reduced]);

  const formatted = formatter ? formatter(display) : formatDefault(display, decimals);

  return (
    <span className={className ? `tabular-nums ${className}` : "tabular-nums"}>
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
}
