import { type RefObject, useEffect, useState } from "react";

export interface FloatingRect {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
}

export function useFloatingAnchor(
  triggerRef: RefObject<HTMLElement | null>,
  open: boolean,
  preferredMaxHeight = 320,
): FloatingRect | null {
  const [rect, setRect] = useState<FloatingRect | null>(null);

  useEffect(() => {
    if (!open) {
      setRect(null);
      return;
    }

    const update = () => {
      const el = triggerRef.current;
      if (!el) return;
      const box = el.getBoundingClientRect();
      const gap = 6;
      const margin = 12;
      const spaceBelow = window.innerHeight - box.bottom - gap - margin;
      const spaceAbove = box.top - gap - margin;

      if (spaceBelow >= 180 || spaceBelow >= spaceAbove) {
        setRect({
          top: box.bottom + gap,
          left: box.left,
          width: box.width,
          maxHeight: Math.max(160, Math.min(preferredMaxHeight, spaceBelow)),
        });
      } else {
        const h = Math.max(160, Math.min(preferredMaxHeight, spaceAbove));
        setRect({
          top: Math.max(margin, box.top - gap - h),
          left: box.left,
          width: box.width,
          maxHeight: h,
        });
      }
    };

    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [open, preferredMaxHeight, triggerRef]);

  return rect;
}
