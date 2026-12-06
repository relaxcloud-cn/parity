import { useEffect, useRef } from "react";

interface Props {
  value: string;
  onChange: (value: string) => void;
  onBlur?: (() => void) | undefined;
  className?: string | undefined;
  placeholder?: string | undefined;
}

export function AutoGrowTextarea({ value, onChange, onBlur, className = "", placeholder }: Props) {
  const ref = useRef<HTMLTextAreaElement | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: resize textarea whenever value changes
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);

  return (
    <textarea
      ref={ref}
      rows={1}
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      onBlur={onBlur}
      className={`block w-full resize-none overflow-hidden rounded-[3px] bg-transparent px-1 py-0.5 leading-[1.45] text-inherit outline-none focus:bg-[#3b5bdb]/[0.06] ${className}`}
    />
  );
}
