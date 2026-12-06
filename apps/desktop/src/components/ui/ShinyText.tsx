import { motion, useReducedMotion } from "motion/react";

interface ShinyTextProps {
  text: string;
  active?: boolean;
  speed?: number;
  className?: string;
}

export function ShinyText({ text, active = true, speed = 2.4, className = "" }: ShinyTextProps) {
  const reduced = useReducedMotion();

  if (!active || reduced) {
    return <span className={className}>{text}</span>;
  }

  return (
    <motion.span
      className={`inline-block bg-clip-text text-transparent ${className}`}
      style={{
        backgroundImage:
          "linear-gradient(110deg, #52525b 0%, #52525b 38%, #10b981 50%, #52525b 62%, #52525b 100%)",
        backgroundSize: "240% 100%",
      }}
      initial={{ backgroundPosition: "120% 50%" }}
      animate={{ backgroundPosition: "-120% 50%" }}
      transition={{
        duration: speed,
        repeat: Number.POSITIVE_INFINITY,
        ease: "linear",
      }}
    >
      {text}
    </motion.span>
  );
}
