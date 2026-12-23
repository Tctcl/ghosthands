import { useEffect, useState, type RefObject } from "react";
import type { AgentAction } from "../../shared/agents.js";
import { MAIN_DISPLAY } from "../../shared/screen.js";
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

/** The Ghosthands mark, cropped to its outline, as used for agent cursors. */
function Mark({ slot }: { slot: number }) {
  return (
    <svg className="agent-mark" viewBox="10 1 45 61" aria-hidden="true">
      <g className="outline">
        <rect x="20" y="5" width="10" height="30" rx="5" />
        <circle cx="37.5" cy="22.5" r="5.5" />
        <circle cx="46" cy="27.5" r="5" />
        <path d="M14 38A18 18 0 0 1 50 38V52A6 6 0 0 1 38 52A6 6 0 0 1 26 52A6 6 0 0 1 14 52Z" />
      </g>
      <g style={{ fill: `var(--agent-${slot})` }}>
        <rect x="20" y="5" width="10" height="30" rx="5" />
        <circle cx="37.5" cy="22.5" r="5.5" />
        <circle cx="46" cy="27.5" r="5" />
        <path d="M14 38A18 18 0 0 1 50 38V52A6 6 0 0 1 38 52A6 6 0 0 1 26 52A6 6 0 0 1 14 52Z" />
      </g>
      <g className="eyes">
        <ellipse cx="27" cy="40" rx="2.6" ry="3.6" />
        <ellipse cx="37" cy="40" rx="2.6" ry="3.6" />
      </g>
    </svg>
  );
}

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
  const [box, setBox] = useState<Box>();

  useEffect(() => {
    let active = true;
    const update = (connected: readonly { readonly nickname: string; readonly paused?: boolean }[]): void => {
      if (!active) return;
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
        // A new key per action restarts the move from the swipe start.
        <Cursor
          key={`${cursor.agentName}-${cursor.seq}`}
          cursor={cursor}
          place={place}
          paused={pausedAgents.has(cursor.agentName)}
        />
      ))}
    </>
  );
}

function Cursor({
  cursor,
  place,
  paused,
}: {
  cursor: CursorState;
  place: (x: number, y: number) => { left: number; top: number };
  paused: boolean;
}) {
  const motion = !reducedMotion();
  const end = place(cursor.x, cursor.y);
  const start = cursor.from === undefined ? end : place(cursor.from.x, cursor.from.y);
  const [at, setAt] = useState(motion ? start : end);
  const { left: endLeft, top: endTop } = end;

  // One frame after mounting at the start, move to the end so the CSS transition runs.
  useEffect(() => {
    if (!motion) return;
    const frame = requestAnimationFrame(() => setAt({ left: endLeft, top: endTop }));
    return () => cancelAnimationFrame(frame);
  }, [endLeft, endTop, motion]);

  return (
    <>
      {motion && cursor.ripple && (
        <span
          key={`ripple-${cursor.seq}`}
          className="agent-ripple"
          style={{ left: end.left, top: end.top, borderColor: `var(--agent-${cursor.slot})` }}
        />
      )}
      <div
        key={`cursor-${cursor.seq}`}
        className={`agent-cursor${paused ? " agent-cursor-paused" : ""}`}
        style={{
          left: (motion ? at : end).left,
          top: (motion ? at : end).top,
          transition: motion && cursor.from !== undefined ? `left ${cursor.durationMs}ms linear, top ${cursor.durationMs}ms linear` : "none",
        }}
      >
        <Mark slot={cursor.slot} />
        <span className="label agent-label" style={{ background: `var(--agent-${cursor.slot})` }}>
          {cursor.agentName}
          {paused ? " · paused" : ""}
          {cursor.label === undefined ? "" : ` · ${cursor.label}`}
        </span>
      </div>
    </>
  );
}
