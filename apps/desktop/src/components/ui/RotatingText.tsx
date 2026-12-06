import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ShinyText } from "./ShinyText";

interface RotatingTextProps {
  text: string;
  shiny?: boolean;
  className?: string;
}

export function RotatingText({ text, shiny = false, className = "" }: RotatingTextProps) {
  const reduced = useReducedMotion();

  if (reduced) {
    return <span className={className}>{text}</span>;
  }

  return (
    <span className={`inline-flex overflow-hidden align-bottom ${className}`}>
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={text}
          className="inline-block truncate"
          initial={{ opacity: 0, y: 7 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -7 }}
          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
        >
          {shiny ? <ShinyText text={text} active /> : text}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}
