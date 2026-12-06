import { motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";

interface AnimatedContentProps {
  children: ReactNode;
  distance?: number;
  duration?: number;
  delay?: number;
  scale?: number;
  className?: string;
}

export function AnimatedContent({
  children,
  distance = 8,
  duration = 0.22,
  delay = 0,
  scale = 0.99,
  className,
}: AnimatedContentProps) {
  const reduced = useReducedMotion();

  if (reduced) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: distance, scale }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -Math.min(distance, 6), scale: 0.99 }}
      transition={{ duration, delay, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  );
}
