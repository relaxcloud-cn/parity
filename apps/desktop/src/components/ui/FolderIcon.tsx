import { motion, useReducedMotion } from "motion/react";

interface FolderIconProps {
  open?: boolean;
  paperCount?: number;
  className?: string;
}

export function FolderIcon({ open = false, paperCount = 2, className = "" }: FolderIconProps) {
  const reduced = useReducedMotion();
  const count = Math.min(Math.max(paperCount, 0), 3);

  return (
    <div
      className={`relative flex h-9 w-9 shrink-0 items-center justify-center ${className}`}
      aria-hidden="true"
    >
      <div className="relative h-6 w-8">
        {/* Back folder tab + body */}
        <div className="absolute -top-1 left-0.5 h-2 w-3.5 rounded-t-[4px] bg-accent-bg/75" />
        <div className="absolute inset-0 rounded-[7px] bg-accent-bg/80 shadow-2xs" />

        {/* Tucked receipt papers */}
        {count >= 1 && (
          <motion.div
            className="absolute left-1.5 right-1.5 top-1 h-4 rounded-[3px] border border-black/5 bg-white shadow-2xs"
            animate={
              open && !reduced ? { y: -6, x: -2.5, rotate: -9 } : { y: -1, x: 0, rotate: -2 }
            }
            transition={{ type: "spring", stiffness: 360, damping: 24 }}
          />
        )}
        {count >= 2 && (
          <motion.div
            className="absolute left-1.5 right-1.5 top-1 h-4 rounded-[3px] border border-black/5 bg-white shadow-2xs"
            animate={
              open && !reduced ? { y: -7.5, x: 2.5, rotate: 8 } : { y: -0.5, x: 0, rotate: 2 }
            }
            transition={{ type: "spring", stiffness: 360, damping: 24 }}
          />
        )}
        {count >= 3 && (
          <motion.div
            className="absolute left-2 right-2 top-1 h-4 rounded-[3px] border border-black/5 bg-white shadow-2xs"
            animate={open && !reduced ? { y: -9, x: 0, rotate: 0 } : { y: 0, x: 0, rotate: 0 }}
            transition={{ type: "spring", stiffness: 360, damping: 24 }}
          />
        )}

        {/* Front folder flap */}
        <motion.div
          className="absolute inset-x-0 bottom-0 h-[19px] origin-bottom rounded-[7px] bg-accent-bg shadow-xs"
          style={{
            backgroundImage:
              "linear-gradient(180deg, rgba(255,255,255,0.22) 0%, rgba(255,255,255,0) 60%)",
          }}
          animate={open && !reduced ? { scaleY: 0.84, skewX: -4 } : { scaleY: 1, skewX: 0 }}
          transition={{ type: "spring", stiffness: 340, damping: 24 }}
        />
      </div>
    </div>
  );
}
