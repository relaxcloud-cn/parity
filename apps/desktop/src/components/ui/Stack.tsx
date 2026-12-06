import { motion, useReducedMotion } from "motion/react";
import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  type StackEngineRefs,
  beginCardDrag,
  handleStackPointerMove,
  handleStackPointerUp,
  placeAllCards,
  sendTopToBack,
  valuesForCard,
} from "./stackEngine";
import {
  type CardValues,
  type DragState,
  ORIGINS,
  STACK_SHADOW,
  type StackLayout,
  type StackSettings,
  clamp,
} from "./stackPhysics";

export interface StackProps {
  cards: ReactNode[];
  layout?: StackLayout;
  visible?: number;
  spread?: number;
  depth?: number;
  radius?: number;
  frame?: number;
  frameColor?: string;
  shadow?: boolean;
  tilt?: number;
  threshold?: number;
  speed?: number;
  sendToBackOnClick?: boolean;
  autoplay?: boolean;
  autoplayDelay?: number;
  pauseOnHover?: boolean;
  activeIndex?: number;
  onChange?: (index: number) => void;
  className?: string;
  style?: CSSProperties;
}

const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

export function Stack({
  cards,
  layout = "deck",
  visible = 4,
  spread = 0.5,
  depth = 0.5,
  radius = 16,
  frame = 0,
  frameColor = "#ffffff",
  shadow = true,
  tilt = 24,
  threshold = 85,
  speed = 1,
  sendToBackOnClick = false,
  autoplay = false,
  autoplayDelay = 3000,
  pauseOnHover = false,
  activeIndex,
  onChange,
  className = "",
  style,
}: StackProps) {
  const count = cards.length;
  const shape: StackLayout = ORIGINS[layout] ? layout : "deck";
  const reduceMotion = useReducedMotion();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [order, setOrder] = useState<number[]>(() => Array.from({ length: count }, (_, i) => i));
  const [dragging, setDragging] = useState(false);
  const [hovered, setHovered] = useState(false);
  const orderRef = useRef(order);
  const valuesRef = useRef(new Map<number, CardValues>());
  const elementsRef = useRef(new Map<number, HTMLElement>());
  const flyingRef = useRef(new Map<number, { turned: boolean }>());
  const dragRef = useRef<DragState | null>(null);
  const aliveRef = useRef(true);
  const mountedRef = useRef(false);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  if (order.length !== count || order.some((index) => index >= count)) {
    const next = order.filter((index) => index < count);
    for (let i = 0; i < count; i++) if (!next.includes(i)) next.push(i);
    orderRef.current = next;
    setOrder(next);
  }

  const nextSettings: StackSettings = {
    layout: shape,
    visible: clamp(Math.round(visible), 1, Math.max(count, 1)),
    spread: clamp(spread, 0, 2),
    depth: clamp(depth, 0, 1),
    tilt: clamp(tilt, 0, 89),
    threshold: Math.max(threshold, 0),
    speed: clamp(speed, 0.2, 4),
    sendToBackOnClick,
    count,
    reduceMotion: !!reduceMotion,
  };
  const settingsRef = useRef<StackSettings>(nextSettings);
  settingsRef.current = nextSettings;

  const engineRefs: StackEngineRefs = {
    rootRef,
    orderRef,
    valuesRef,
    elementsRef,
    flyingRef,
    dragRef,
    aliveRef,
    settingsRef,
    setOrder,
    setDragging,
  };
  const engineHolder = useRef(engineRefs);
  engineHolder.current = engineRefs;

  const listenersRef = useRef<{
    move: (e: PointerEvent) => void;
    up: (e: PointerEvent) => void;
  } | null>(null);

  const detachListeners = () => {
    if (!listenersRef.current) return;
    window.removeEventListener("pointermove", listenersRef.current.move);
    window.removeEventListener("pointerup", listenersRef.current.up);
    window.removeEventListener("pointercancel", listenersRef.current.up);
  };

  if (!listenersRef.current) {
    listenersRef.current = {
      move: (e) => handleStackPointerMove(engineHolder.current, e),
      up: (e) => handleStackPointerUp(engineHolder.current, e, detachListeners),
    };
  }

  const onDown = (event: ReactPointerEvent<HTMLDivElement>, index: number) => {
    if (event.button !== 0 || dragRef.current) return;
    if (orderRef.current[0] !== index || flyingRef.current.has(index)) return;
    beginCardDrag(
      engineHolder.current,
      index,
      event.clientX,
      event.clientY,
      event.pointerId,
      event.timeStamp,
      event.currentTarget,
    );
    if (event.pointerType === "mouse") event.preventDefault();
    if (listenersRef.current) {
      window.addEventListener("pointermove", listenersRef.current.move);
      window.addEventListener("pointerup", listenersRef.current.up);
      window.addEventListener("pointercancel", listenersRef.current.up);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;
    if (["ArrowRight", "ArrowDown", "Enter", " "].includes(event.key)) {
      event.preventDefault();
      sendTopToBack(engineHolder.current, null);
    }
  };

  useIsomorphicLayoutEffect(() => {
    orderRef.current = order;
    placeAllCards(engineHolder.current, { stagger: mountedRef.current ? 0 : 0.05 });
    mountedRef.current = true;
  }, [order, shape, visible, spread, depth, speed, count]);

  const top = order[0];
  const changedRef = useRef(false);
  useEffect(() => {
    if (!changedRef.current) {
      changedRef.current = true;
      return;
    }
    if (top !== undefined) onChangeRef.current?.(top);
  }, [top]);

  useEffect(() => {
    if (activeIndex === undefined || activeIndex < 0 || activeIndex >= count) return;
    if (orderRef.current[0] === activeIndex) return;
    const pos = orderRef.current.indexOf(activeIndex);
    if (pos <= 0) return;
    const rotated = [...orderRef.current.slice(pos), ...orderRef.current.slice(0, pos)];
    orderRef.current = rotated;
    setOrder(rotated);
  }, [activeIndex, count]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: restart autoplay timer on order change
  useEffect(() => {
    if (!autoplay || count < 2 || dragging || (pauseOnHover && hovered)) return undefined;
    const timer = setTimeout(
      () => sendTopToBack(engineHolder.current, null),
      Math.max(300, autoplayDelay),
    );
    return () => clearTimeout(timer);
  }, [autoplay, autoplayDelay, pauseOnHover, hovered, dragging, order, count]);

  useEffect(() => {
    aliveRef.current = true;
    const values = valuesRef.current;
    const listeners = listenersRef.current;
    return () => {
      aliveRef.current = false;
      if (dragRef.current?.idle) clearTimeout(dragRef.current.idle);
      if (listeners) {
        window.removeEventListener("pointermove", listeners.move);
        window.removeEventListener("pointerup", listeners.up);
        window.removeEventListener("pointercancel", listeners.up);
      }
      for (const group of values.values()) {
        for (const v of Object.values(group)) v.stop();
      }
    };
  }, []);

  const [originX, originY] = ORIGINS[shape];
  const innerRadius = Math.max(0, radius - frame);

  return (
    <div
      ref={rootRef}
      className={`relative h-full w-full outline-none ${className}`.trim()}
      style={style}
      onKeyDown={onKeyDown}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {cards.map((card, index) => {
        const values = valuesForCard(engineRefs, index);
        const isTop = order[0] === index;
        return (
          <motion.div
            // biome-ignore lint/suspicious/noArrayIndexKey: card slot indices track stable physics state
            key={index}
            ref={(el) => {
              if (el) elementsRef.current.set(index, el);
              else elementsRef.current.delete(index);
            }}
            className="absolute inset-0 select-none will-change-transform"
            data-top={isTop ? "" : undefined}
            aria-hidden={isTop ? undefined : true}
            style={{
              x: values.x,
              y: values.y,
              rotate: values.rotate,
              scale: values.scale,
              zIndex: values.z,
              opacity: values.opacity,
              originX,
              originY,
              cursor: isTop ? (dragging ? "grabbing" : "grab") : "default",
              touchAction: isTop ? "pan-y" : "auto",
            }}
            onPointerDown={(event) => onDown(event, index)}
          >
            <motion.div
              className="absolute inset-0 overflow-hidden will-change-transform"
              style={{
                rotateX: values.tiltX,
                rotateY: values.tiltY,
                rotate: values.spin,
                scale: values.lift,
                originX: values.grabX,
                originY: values.grabY,
                transformPerspective: 800,
                borderRadius: radius,
                padding: frame,
                backgroundColor: frame > 0 ? frameColor : "transparent",
                boxShadow: shadow ? STACK_SHADOW : "none",
              }}
            >
              <div
                className="relative h-full w-full overflow-hidden"
                style={{ borderRadius: innerRadius }}
              >
                {card}
              </div>
              <motion.div
                className="pointer-events-none absolute inset-0 bg-black"
                style={{ opacity: values.shade, borderRadius: radius }}
              />
            </motion.div>
          </motion.div>
        );
      })}
    </div>
  );
}
