import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { AgentAction, ConnectedAgent } from "../../shared/agents.js";
import { DEFAULT_CURSOR_LOOK, type CursorLook } from "../../shared/cursors.js";
import { MAIN_DISPLAY } from "../../shared/screen.js";
import { CursorMark } from "./CursorMark";
import { parseTranslate, planMove } from "./cursorMotion";
import "./agentcontrols/agentcontrols.css";

interface CursorState {
  readonly agentName: string;
  readonly slot: number;
  readonly x: number;
  readonly y: number;
  /** Where a swipe started; the cursor moves from here to (x, y). */
  readonly from: { x: number; y: number } | undefined;
  readonly durationMs: number;
  readonly label: string | undefined;
  /** Changes on every action, to restart animations. */
  readonly seq: number;
  readonly ripple: boolean;
}

interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly videoWidth: number;
  readonly videoHeight: number;
}

const reducedMotion = () =>
  document.documentElement.dataset.motion === "reduced" || window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Every agent's cursor over a device's screen. The agent is never hidden: each tap shows a
 * ripple, each swipe moves the cursor along its path, and the name label is always shown.
 */
export function AgentCursors({
  serial,
  display = MAIN_DISPLAY,
  canvasRef,
}: {
  serial: string;
  display?: string;
  canvasRef: RefObject<HTMLCanvasElement | null>;
}) {
  const [cursors, setCursors] = useState<ReadonlyMap<string, CursorState>>(new Map());
  const [pausedAgents, setPausedAgents] = useState<ReadonlySet<string>>(new Set());
  const [styles, setStyles] = useState<ReadonlyMap<string, { readonly slot: number; readonly look: CursorLook }>>(new Map());
  const [box, setBox] = useState<Box>();

  useEffect(() => {
    let active = true;
    const update = (connected: readonly ConnectedAgent[]): void => {
      if (!active) return;
      // An agent that left keeps its look for as long as its cursor stands there.
      setStyles((known) => {
        const next = new Map(known);
        for (const agent of connected) next.set(agent.nickname, { slot: agent.slot, look: agent.look ?? DEFAULT_CURSOR_LOOK });
        return next;
      });
      setPausedAgents(new Set(connected.filter((agent) => agent.paused === true).map((agent) => agent.nickname)));
    };
    void window.ghosthands.agentsState().then(
      (state) => update(state.connected),
      () => undefined,
    );
    const unsubscribe = window.ghosthands.onAgentsEvent((event) => {
      if (event.kind === "state") update(event.state.connected);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) return;
    const measure = () =>
      setBox({
        left: canvas.offsetLeft,
        top: canvas.offsetTop,
        width: canvas.offsetWidth,
        height: canvas.offsetHeight,
        videoWidth: canvas.width,
        videoHeight: canvas.height,
      });
    const observer = new ResizeObserver(measure);
    observer.observe(canvas);
    measure();
    return () => observer.disconnect();
  }, [canvasRef]);

  useEffect(() => {
    let seq = 0;
    return window.ghosthands.onAgentsEvent((event) => {
      if (event.kind !== "action" || event.action.serial !== serial) return;
      const action: AgentAction = event.action;
      if ((action.display ?? MAIN_DISPLAY) !== display) return;
      seq += 1;
      setCursors((current) => {
        const previous = current.get(action.agentName);
        const last = action.points.at(-1) ?? (previous === undefined ? undefined : { x: previous.x, y: previous.y });
        if (last === undefined && action.label === undefined) return current;
        const next = new Map(current);
        next.set(action.agentName, {
          agentName: action.agentName,
          slot: action.slot,
          x: last?.x ?? 0,
          y: last?.y ?? 0,
          from: action.kind === "swipe" ? action.points[0] : undefined,
          durationMs: action.durationMs,
          label: action.label,
          seq,
          ripple: action.kind === "tap" || action.kind === "long_press",
        });
        return next;
      });
      // Re-measure: the video size is known once frames arrive.
      const canvas = canvasRef.current;
      if (canvas !== null) {
        setBox({
          left: canvas.offsetLeft,
          top: canvas.offsetTop,
          width: canvas.offsetWidth,
          height: canvas.offsetHeight,
          videoWidth: canvas.width,
          videoHeight: canvas.height,
        });
      }
    });
  }, [serial, display, canvasRef]);

  if (box === undefined || box.videoWidth === 0) return null;
  const place = (x: number, y: number) => ({
    left: box.left + (x / box.videoWidth) * box.width,
    top: box.top + (y / box.videoHeight) * box.height,
  });

  return (
    <>
      {[...cursors.values()].map((cursor) => (
        <Cursor
          key={cursor.agentName}
          cursor={cursor}
          slot={styles.get(cursor.agentName)?.slot ?? cursor.slot}
          look={styles.get(cursor.agentName)?.look ?? DEFAULT_CURSOR_LOOK}
          place={place}
          paused={pausedAgents.has(cursor.agentName)}
        />
      ))}
    </>
  );
}

function Cursor({
  cursor,
  slot,
  look,
  place,
  paused,
}: {
  cursor: CursorState;
  slot: number;
  look: CursorLook;
  place: (x: number, y: number) => { left: number; top: number };
  paused: boolean;
}) {
  const elementRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLSpanElement>(null);
  const drawnSeq = useRef<number>(undefined);
  const { left, top } = place(cursor.x, cursor.y);
  const start = cursor.from === undefined ? undefined : place(cursor.from.x, cursor.from.y);
  const startLeft = start?.left;
  const startTop = start?.top;
  const { seq, durationMs, ripple } = cursor;

  // Always moves on from where the cursor is right now, even in the middle of another move.
  useLayoutEffect(() => {
    const element = elementRef.current;
    if (element === null) return;
    const first = drawnSeq.current === undefined;
    const isNewAction = drawnSeq.current !== seq;
    drawnSeq.current = seq;
    const to = { x: left, y: top };
    const swipe =
      startLeft === undefined || startTop === undefined ? undefined : { from: { x: startLeft, y: startTop }, durationMs };
    const now = first ? (swipe?.from ?? to) : (parseTranslate(getComputedStyle(element).translate) ?? to);
    if (isNewAction || reducedMotion()) for (const animation of element.getAnimations()) animation.cancel();
    element.style.translate = `${left}px ${top}px`;
    if (!isNewAction || reducedMotion()) return;
    const move = planMove(now, to, swipe);
    if (move !== undefined) {
      element.animate(
        move.frames.map(({ at, offset, easing }) => ({ translate: `${at.x}px ${at.y}px`, offset, easing })),
        { duration: move.durationMs },
      );
    }
    if (first) bodyRef.current?.animate([{ scale: 0.4, opacity: 0 }, { scale: 1, opacity: 1 }], { duration: 180, easing: "ease-out" });
    else if (ripple) bodyRef.current?.animate([{ scale: 1 }, { scale: 0.82 }, { scale: 1 }], { duration: 260, easing: "ease-in-out" });
  }, [seq, left, top, startLeft, startTop, durationMs, ripple]);

  return (
    <>
      {ripple && !reducedMotion() && (
        <span key={`ripple-${seq}`} className="agent-ripple" style={{ left, top, borderColor: `var(--agent-${slot})` }} />
      )}
      <div ref={elementRef} className={`agent-cursor${paused ? " agent-cursor-paused" : ""}`}>
        <span ref={bodyRef} className="agent-cursor-body">
          <CursorMark slot={slot} look={look} />
        </span>
        <span className="label agent-label" style={{ background: `var(--agent-${slot})` }}>
          {cursor.agentName}
          {paused ? " · paused" : ""}
          {cursor.label === undefined ? "" : ` · ${cursor.label}`}
        </span>
      </div>
    </>
  );
}
