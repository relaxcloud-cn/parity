import { animate } from "motion/react";
import {
  CLICK_SLOP,
  type CardValues,
  type DragState,
  EXITS,
  FLICK_SPEED,
  LEAN_REACH,
  LEAN_SPEED,
  PRESS_SCALE,
  type SpringKind,
  type StackSettings,
  clamp,
  clearOfPile,
  createCardValues,
  mix,
  noise,
  placement,
  releaseVelocity,
  springFor,
} from "./stackPhysics";

export interface StackEngineRefs {
  rootRef: { current: HTMLDivElement | null };
  orderRef: { current: number[] };
  valuesRef: { current: Map<number, CardValues> };
  elementsRef: { current: Map<number, HTMLElement> };
  flyingRef: { current: Map<number, { turned: boolean }> };
  dragRef: { current: DragState | null };
  aliveRef: { current: boolean };
  settingsRef: { current: StackSettings };
  setOrder: (next: number[]) => void;
  setDragging: (dragging: boolean) => void;
}

export interface PlaceOptions {
  delay?: number;
  lift?: number;
  kind?: SpringKind;
  velocity?: [number, number] | null;
  keepZ?: boolean;
}

export function valuesForCard(refs: StackEngineRefs, index: number): CardValues {
  let values = refs.valuesRef.current.get(index);
  if (!values) {
    const position = Math.max(0, refs.orderRef.current.indexOf(index));
    values = createCardValues(refs.settingsRef.current, index, position);
    refs.valuesRef.current.set(index, values);
  }
  return values;
}

export function settleCardFace(values: CardValues, s: StackSettings, delay = 0) {
  const transition = springFor(s, "face", { delay });
  animate(values.tiltX, 0, transition);
  animate(values.tiltY, 0, transition);
  animate(values.spin, 0, transition);
  animate(values.lift, 1, transition);
}

export function placeStackCard(
  refs: StackEngineRefs,
  index: number,
  position: number,
  opts: PlaceOptions = {},
) {
  const { delay = 0, lift = 0, kind = "place", velocity = null, keepZ = false } = opts;
  const s = refs.settingsRef.current;
  const values = valuesForCard(refs, index);
  const shown = Math.min(position, s.visible - 1);
  const target = placement(s.layout, shown, index, s.spread, s.depth);
  if (lift > 0 && shown > 0) {
    const ahead = placement(s.layout, shown - 1, index, s.spread, s.depth);
    target.x = mix(target.x, ahead.x, lift);
    target.y = mix(target.y, ahead.y, lift);
    target.rotate = mix(target.rotate, ahead.rotate, lift);
    target.scale = mix(target.scale, ahead.scale, lift);
  }
  const motionSpring = springFor(s, kind, { delay });
  const fade = {
    duration: s.reduceMotion ? 0.2 : 0.35 / s.speed,
    ease: "easeOut" as const,
    delay,
  };
  if (!keepZ) values.z.set(s.count - position);
  animate(values.x, target.x, velocity ? { ...motionSpring, velocity: velocity[0] } : motionSpring);
  animate(values.y, target.y, velocity ? { ...motionSpring, velocity: velocity[1] } : motionSpring);
  animate(values.rotate, target.rotate, motionSpring);
  animate(values.scale, target.scale, motionSpring);
  settleCardFace(values, s, delay);
  animate(values.opacity, position < s.visible ? 1 : 0, fade);
  animate(values.shade, Math.min(0.45, shown * s.depth * 0.12 * (1 - lift)), fade);
}

export function placeAllCards(
  refs: StackEngineRefs,
  opts: {
    stagger?: number;
    lift?: number;
    released?: number;
    velocity?: [number, number] | null;
    kind?: SpringKind;
  } = {},
) {
  const { stagger = 0, lift = 0, released = -1, velocity = null, kind = "place" } = opts;
  const drag = refs.dragRef.current;
  refs.orderRef.current.forEach((index, position) => {
    const flight = refs.flyingRef.current.get(index);
    if (flight && !flight.turned) return;
    if (drag?.moved && drag.card === index) return;
    const isReleased = index === released;
    placeStackCard(refs, index, position, {
      delay: position * stagger,
      lift: position > 0 ? lift : 0,
      kind: flight ? "tuck" : isReleased ? "settle" : kind,
      velocity: isReleased ? velocity : null,
      keepZ: !!flight,
    });
  });
}

function watchCardFlight(
  refs: StackEngineRefs,
  top: number,
  flight: { turned: boolean },
  out: [number, number],
  dir: [number, number],
) {
  const s = refs.settingsRef.current;
  const values = valuesForCard(refs, top);
  const span = Math.max(Math.hypot(out[0] - values.x.get(), out[1] - values.y.get()), 1);
  let landed = false;
  const turn = () => {
    flight.turned = true;
    const pos = refs.orderRef.current.indexOf(top);
    if (pos >= 0) placeStackCard(refs, top, pos, { kind: "tuck", keepZ: !landed });
  };
  const land = () => {
    landed = true;
    if (refs.flyingRef.current.get(top) === flight) refs.flyingRef.current.delete(top);
    const pos = refs.orderRef.current.indexOf(top);
    if (pos >= 0) values.z.set(refs.settingsRef.current.count - pos);
  };
  const fallback = setTimeout(() => {
    if (!flight.turned) turn();
    if (!landed) land();
  }, 1500 / s.speed);
  const watch = () => {
    if (!refs.aliveRef.current || (flight.turned && landed)) {
      clearTimeout(fallback);
      return;
    }
    const outward = values.x.getVelocity() * dir[0] + values.y.getVelocity() * dir[1];
    const dist = Math.hypot(out[0] - values.x.get(), out[1] - values.y.get());
    if (!flight.turned && (dist <= span * 0.06 || outward < 0)) turn();
    const clear = clearOfPile(
      top,
      refs.elementsRef.current,
      refs.flyingRef.current,
      refs.valuesRef.current,
    );
    if (!landed && (clear || (flight.turned && outward < 0))) land();
    requestAnimationFrame(watch);
  };
  requestAnimationFrame(watch);
}

export function sendTopToBack(
  refs: StackEngineRefs,
  direction: [number, number] | null,
  velocity: [number, number] | null = null,
) {
  const s = refs.settingsRef.current;
  const current = refs.orderRef.current;
  const top = current[0];
  if (current.length < 2 || top === undefined) return;
  if (refs.flyingRef.current.has(top)) return;
  const next = [...current.slice(1), top];
  if (s.reduceMotion) {
    refs.orderRef.current = next;
    refs.setOrder(next);
    return;
  }
  const baseDir = direction ??
    EXITS[s.layout] ?? [Math.cos(noise(top + 9) * 6.283), Math.sin(noise(top + 9) * 6.283)];
  const len = Math.hypot(baseDir[0], baseDir[1]) || 1;
  const dir: [number, number] = [baseDir[0] / len, baseDir[1] / len];
  const bounds = refs.rootRef.current?.getBoundingClientRect();
  const clearance = Math.min(
    (bounds?.width || 240) / Math.max(Math.abs(dir[0]), 0.01),
    (bounds?.height || 200) / Math.max(Math.abs(dir[1]), 0.01),
  );
  const home = placement(s.layout, 0, top, s.spread, s.depth);
  const travel = clearance * 1.08 + 36;
  const out: [number, number] = [home.x + dir[0] * travel, home.y + dir[1] * travel];
  const values = valuesForCard(refs, top);
  const launch = springFor(s, "fling");
  const flight = { turned: false };
  refs.flyingRef.current.set(top, flight);
  values.z.set(s.count + 1);
  animate(values.x, out[0], velocity ? { ...launch, velocity: velocity[0] } : launch);
  animate(values.y, out[1], velocity ? { ...launch, velocity: velocity[1] } : launch);
  settleCardFace(values, s);
  refs.orderRef.current = next;
  refs.setOrder(next);
  watchCardFlight(refs, top, flight, out, dir);
}

function applyDragLean(refs: StackEngineRefs, drag: DragState) {
  const s = refs.settingsRef.current;
  if (s.reduceMotion) return;
  const values = valuesForCard(refs, drag.card);
  const offsetX = values.x.get() - drag.homeX;
  const offsetY = values.y.get() - drag.homeY;
  const sideways =
    clamp(drag.vx / LEAN_SPEED, -1, 1) * 0.7 + clamp(offsetX / LEAN_REACH, -1, 1) * 0.3;
  const upward =
    clamp(-drag.vy / LEAN_SPEED, -1, 1) * 0.7 + clamp(-offsetY / LEAN_REACH, -1, 1) * 0.3;
  const follow = springFor(s, "lean");
  animate(values.tiltY, sideways * s.tilt, follow);
  animate(values.tiltX, upward * s.tilt, follow);
  animate(values.spin, clamp(offsetX / LEAN_REACH, -1, 1) * 6, follow);
}

export function handleStackPointerMove(refs: StackEngineRefs, event: PointerEvent) {
  const drag = refs.dragRef.current;
  if (!drag || event.pointerId !== drag.id) return;
  const s = refs.settingsRef.current;
  const dx = event.clientX - drag.startX;
  const dy = event.clientY - drag.startY;
  const values = valuesForCard(refs, drag.card);
  if (!drag.moved) {
    if (Math.hypot(dx, dy) < CLICK_SLOP) return;
    drag.moved = true;
    values.x.stop();
    values.y.stop();
    drag.originX = values.x.get() - dx;
    drag.originY = values.y.get() - dy;
    try {
      drag.element.setPointerCapture(drag.id);
    } catch {
      drag.capture = false;
    }
    refs.setDragging(true);
  }
  values.x.set(drag.originX + dx);
  values.y.set(drag.originY + dy);
  drag.samples.push([event.clientX, event.clientY, event.timeStamp]);
  if (drag.samples.length > 12) drag.samples.shift();
  [drag.vx, drag.vy] = releaseVelocity(drag.samples, event.timeStamp);
  applyDragLean(refs, drag);
  if (drag.idle) clearTimeout(drag.idle);
  drag.idle = setTimeout(() => {
    if (refs.dragRef.current !== drag) return;
    drag.vx = 0;
    drag.vy = 0;
    applyDragLean(refs, drag);
  }, 70);
  const progress = clamp(Math.hypot(dx, dy) / Math.max(s.threshold, 1), 0, 1);
  if (Math.abs(progress - drag.progress) > 0.02) {
    drag.progress = progress;
    placeAllCards(refs, { lift: progress * 0.4, kind: "settle" });
  }
}

function finishCardDrop(refs: StackEngineRefs, drag: DragState, event: PointerEvent) {
  const s = refs.settingsRef.current;
  const dx = event.clientX - drag.startX;
  const dy = event.clientY - drag.startY;
  const [vx, vy] = releaseVelocity(drag.samples, event.timeStamp);
  const distance = Math.hypot(dx, dy);
  const pace = Math.hypot(vx, vy);
  const flick = pace > FLICK_SPEED && distance > 16 && vx * dx + vy * dy > 0;
  if (event.type === "pointerup" && s.count > 1 && (distance > s.threshold || flick)) {
    sendTopToBack(refs, pace > 300 ? [vx, vy] : [dx, dy], [vx, vy]);
    return;
  }
  placeAllCards(refs, {
    released: drag.card,
    velocity: [clamp(vx, -3000, 3000), clamp(vy, -3000, 3000)],
  });
}

export function handleStackPointerUp(
  refs: StackEngineRefs,
  event: PointerEvent,
  detach: () => void,
) {
  const drag = refs.dragRef.current;
  if (!drag || event.pointerId !== drag.id) return;
  refs.dragRef.current = null;
  if (drag.idle) clearTimeout(drag.idle);
  detach();
  try {
    drag.element.releasePointerCapture(drag.id);
  } catch {
    drag.capture = false;
  }
  const s = refs.settingsRef.current;
  if (!drag.moved) {
    if (event.type === "pointerup" && s.sendToBackOnClick) sendTopToBack(refs, null);
    else settleCardFace(valuesForCard(refs, drag.card), s);
    return;
  }
  refs.setDragging(false);
  finishCardDrop(refs, drag, event);
}

export function beginCardDrag(
  refs: StackEngineRefs,
  index: number,
  clientX: number,
  clientY: number,
  pointerId: number,
  timeStamp: number,
  element: HTMLElement,
) {
  const s = refs.settingsRef.current;
  const values = valuesForCard(refs, index);
  const home = placement(s.layout, 0, index, s.spread, s.depth);
  const bounds = element.getBoundingClientRect();
  values.grabX.set(clamp((clientX - bounds.left) / Math.max(bounds.width, 1), 0, 1));
  values.grabY.set(clamp((clientY - bounds.top) / Math.max(bounds.height, 1), 0, 1));
  if (!s.reduceMotion) animate(values.lift, PRESS_SCALE, springFor(s, "press"));
  refs.dragRef.current = {
    card: index,
    id: pointerId,
    element,
    startX: clientX,
    startY: clientY,
    originX: 0,
    originY: 0,
    homeX: home.x,
    homeY: home.y,
    vx: 0,
    vy: 0,
    idle: null,
    moved: false,
    progress: 0,
    capture: true,
    samples: [[clientX, clientY, timeStamp]],
  };
}
