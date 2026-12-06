import { motion, useReducedMotion } from "motion/react";
import { type ReactNode, useState } from "react";

interface GlareHoverProps {
  children: ReactNode;
  glareColor?: string;
  duration?: number;
  className?: string;
}

export function GlareHover({
  children,
  glareColor = "rgba(255, 255, 255, 0.45)",
  duration = 0.65,
  className = "",
}: GlareHoverProps) {
  const reduced = useReducedMotion();
  const [sweepKey, setSweepKey] = useState(0);

  return (
    <div
      onMouseEnter={() => {
        if (!reduced) setSweepKey((k) => k + 1);
      }}
      className={`relative overflow-hidden ${className}`}
    >
      {children}
      {!reduced && sweepKey > 0 && (
        <motion.span
          key={sweepKey}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-10"
          style={{
            background: `linear-gradient(115deg, transparent 30%, ${glareColor} 50%, transparent 70%)`,
          }}
          initial={{ x: "-120%", opacity: 0.9 }}
          animate={{ x: "120%", opacity: 0 }}
          transition={{ duration, ease: [0.22, 1, 0.36, 1] }}
        />
      )}
    </div>
  );
}
