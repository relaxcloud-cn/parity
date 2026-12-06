import { type MotionValue, type Transition, motionValue } from "motion/react";

export type StackLayout = "fan" | "cascade" | "deck" | "pile";
export type SpringKind = "place" | "settle" | "tuck" | "face" | "lean" | "press" | "fling";

export interface StackSettings {
  layout: StackLayout;
  visible: number;
  spread: number;
  depth: number;
  tilt: number;
  threshold: number;
  speed: number;
  sendToBackOnClick: boolean;
  count: number;
  reduceMotion: boolean;
}

export interface CardValues {
  x: MotionValue<number>;
  y: MotionValue<number>;
  rotate: MotionValue<number>;
  scale: MotionValue<number>;
  tiltX: MotionValue<number>;
  tiltY: MotionValue<number>;
  spin: MotionValue<number>;
  lift: MotionValue<number>;
  grabX: MotionValue<number>;
  grabY: MotionValue<number>;
  z: MotionValue<number>;
  opacity: MotionValue<number>;
  shade: MotionValue<number>;
}

export interface DragState {
  card: number;
  id: number;
  element: HTMLElement;
  startX: number;
  startY: number;
  originX: number;
  originY: number;
  homeX: number;
  homeY: number;
  vx: number;
  vy: number;
  idle: ReturnType<typeof setTimeout> | null;
  moved: boolean;
  progress: number;
  capture: boolean;
  samples: Array<[number, number, number]>;
}

export const ORIGINS: Record<StackLayout, [number, number]> = {
  fan: [0.9, 0.9],
  cascade: [0.5, 0.5],
  deck: [0.5, 0],
  pile: [0.5, 0.5],
};

export const EXITS: Partial<Record<StackLayout, [number, number]>> = {
  fan: [1, -0.3],
  cascade: [0.8, 0.6],
  deck: [0, 1],
};

export const STACK_SHADOW =
  "0 14px 34px -10px rgba(15, 23, 42, 0.24), 0 3px 8px -2px rgba(15, 23, 42, 0.1)";
export const CLICK_SLOP = 6;
export const FLICK_SPEED = 650;
export const LEAN_SPEED = 1300;
export const LEAN_REACH = 260;
export const PRESS_SCALE = 1.03;

const SPRINGS: Record<SpringKind, [number, number]> = {
  place: [260, 24],
  settle: [320, 34],
  tuck: [240, 28],
  face: [240, 30],
  lean: [240, 28],
  press: [420, 34],
  fling: [650, 42],
};

export const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export const noise = (seed: number) => {
  const value = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return value - Math.floor(value);
};

export function placement(
  layout: StackLayout,
  position: number,
  card: number,
  spread: number,
  depth: number,
) {
  if (layout === "cascade") {
    return {
      x: -position * spread * 28,
      y: -position * spread * 28,
      rotate: 0,
      scale: 1 - position * depth * 0.07,
    };
  }
  if (layout === "deck") {
    return {
      x: 0,
      y: -position * spread * 26,
      rotate: 0,
      scale: 1 - position * depth * 0.08,
    };
  }
  if (layout === "pile") {
    return {
      x: (noise(card + 1) - 0.5) * spread * 56,
      y: (noise(card + 2) - 0.5) * spread * 44,
      rotate: (noise(card + 3) - 0.5) * spread * 40,
      scale: 1 - position * depth * 0.03,
    };
  }
  return { x: 0, y: 0, rotate: position * spread * 8, scale: 1 - position * depth * 0.12 };
}

export function releaseVelocity(
  samples: Array<[number, number, number]>,
  time: number,
): [number, number] {
  const recent = samples.filter((sample) => time - sample[2] <= 100);
  const first = recent[0];
  const last = recent[recent.length - 1];
  if (recent.length < 2 || !first || !last) return [0, 0];
  const elapsed = Math.max((last[2] - first[2]) / 1000, 0.008);
  return [(last[0] - first[0]) / elapsed, (last[1] - first[1]) / elapsed];
}

export function springFor(
  s: StackSettings,
  kind: SpringKind,
  extra: Record<string, unknown> = {},
): Transition {
  if (s.reduceMotion) {
    return { duration: 0.2, ease: "easeOut", delay: (extra.delay as number) || 0 };
  }
  const [stiffness, damping] = SPRINGS[kind];
  return {
    type: "spring",
    stiffness: stiffness * s.speed * s.speed,
    damping: damping * s.speed,
    restDelta: 0.01,
    restSpeed: 0.5,
    ...extra,
  };
}

export function createCardValues(s: StackSettings, index: number, position: number): CardValues {
  const start = placement(
    s.layout,
    s.reduceMotion ? Math.min(position, s.visible - 1) : 0,
    index,
    s.spread,
    s.depth,
  );
  return {
    x: motionValue(start.x),
    y: motionValue(start.y),
    rotate: motionValue(start.rotate),
    scale: motionValue(start.scale),
    tiltX: motionValue(0),
    tiltY: motionValue(0),
    spin: motionValue(0),
    lift: motionValue(1),
    grabX: motionValue(0.5),
    grabY: motionValue(0.5),
    z: motionValue(s.count - position),
    opacity: motionValue(position < s.visible ? 1 : 0),
    shade: motionValue(0),
  };
}

export function clearOfPile(
  top: number,
  elements: Map<number, HTMLElement>,
  flying: Map<number, { turned: boolean }>,
  valuesMap: Map<number, CardValues>,
): boolean {
  const element = elements.get(top);
  if (!element) return true;
  const mine = element.getBoundingClientRect();
  for (const [index, other] of elements) {
    const opacity = valuesMap.get(index)?.opacity.get() ?? 0;
    if (index === top || flying.has(index) || opacity < 0.5) continue;
    const box = other.getBoundingClientRect();
    if (
      mine.left < box.right &&
      mine.right > box.left &&
      mine.top < box.bottom &&
      mine.bottom > box.top
    ) {
      return false;
    }
  }
  return true;
}
