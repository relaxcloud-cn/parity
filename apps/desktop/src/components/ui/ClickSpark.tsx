import { useReducedMotion } from "motion/react";
import { type MouseEvent, type ReactNode, useCallback, useEffect, useRef } from "react";

interface Spark {
  x: number;
  y: number;
  angle: number;
  startTime: number;
}

interface ClickSparkProps {
  children: ReactNode;
  sparkColor?: string;
  sparkSize?: number;
  sparkRadius?: number;
  sparkCount?: number;
  duration?: number;
  className?: string;
}

export function ClickSpark({
  children,
  sparkColor = "#10b981",
  sparkSize = 8,
  sparkRadius = 22,
  sparkCount = 8,
  duration = 400,
  className = "relative inline-flex",
}: ClickSparkProps) {
  const reduced = useReducedMotion();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sparksRef = useRef<Spark[]>([]);
  const rafRef = useRef<number | null>(null);

  const draw = useCallback(
    (now: number) => {
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext("2d");
      if (!canvas || !ctx) {
        rafRef.current = null;
        return;
      }

      ctx.clearRect(0, 0, canvas.width, canvas.height);
      sparksRef.current = sparksRef.current.filter((spark) => {
        const elapsed = now - spark.startTime;
        if (elapsed >= duration) return false;
        const progress = elapsed / duration;
        const eased = progress * (2 - progress);
        const dist = eased * sparkRadius;
        const len = sparkSize * (1 - eased);
        const x1 = spark.x + dist * Math.cos(spark.angle);
        const y1 = spark.y + dist * Math.sin(spark.angle);
        const x2 = spark.x + (dist + len) * Math.cos(spark.angle);
        const y2 = spark.y + (dist + len) * Math.sin(spark.angle);

        ctx.strokeStyle = sparkColor;
        ctx.globalAlpha = 1 - progress;
        ctx.lineWidth = 1.75;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        return true;
      });

      ctx.globalAlpha = 1;
      if (sparksRef.current.length > 0) {
        rafRef.current = window.requestAnimationFrame(draw);
      } else {
        rafRef.current = null;
      }
    },
    [duration, sparkColor, sparkRadius, sparkSize],
  );

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const handleClick = (e: MouseEvent<HTMLDivElement>) => {
    if (reduced) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (canvas.width !== Math.ceil(rect.width) || canvas.height !== Math.ceil(rect.height)) {
      canvas.width = Math.ceil(rect.width);
      canvas.height = Math.ceil(rect.height);
    }
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const now = performance.now();
    for (let i = 0; i < sparkCount; i++) {
      sparksRef.current.push({ x, y, angle: (2 * Math.PI * i) / sparkCount, startTime: now });
    }
    if (rafRef.current === null) {
      rafRef.current = window.requestAnimationFrame(draw);
    }
  };

  return (
    <div className={className} onClickCapture={handleClick}>
      <canvas
        ref={canvasRef}
        className="pointer-events-none absolute -inset-4 z-10 h-[calc(100%+32px)] w-[calc(100%+32px)]"
      />
      {children}
    </div>
  );
}
