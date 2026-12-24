import { Fragment, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import type { Size } from "../../shared/geometry.js";
import { toVideoNormalized, toVideoVector, type QuarterTurn } from "../../shared/screen.js";
import {
  accumulateMouseLook,
  activationActive,
  joystickTouchPoint,
  joystickVectorFromBindings,
  mouseLookPoint,
  swipePoint,
  type GameControl,
  type GamePoint,
  type GameProfile,
  type GameTouch,
  type GamepadLike,
  type MouseLookControl,
} from "../../shared/games.js";

export interface ScreenGameProps {
  readonly profile: GameProfile;
  readonly editing: boolean;
  readonly selectedControlId?: string | undefined;
  readonly onSelectControl: (id: string | undefined) => void;
  readonly onUpdateControl: (control: GameControl) => void;
}

interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

const POINTER_ID_COUNT = 10;

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function sameBox(a: Box, b: Box): boolean {
  return a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height;
}

/** Measures the phone screen canvas relative to the `.phone` wrapper, like AgentCursors does. */
function useCanvasBox(canvasRef: RefObject<HTMLCanvasElement | null>): Box | undefined {
  const [box, setBox] = useState<Box>();
  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) return;
    const measure = (): void => {
      const next: Box = {
        left: canvas.offsetLeft,
        top: canvas.offsetTop,
        width: canvas.offsetWidth,
        height: canvas.offsetHeight,
      };
      setBox((previous) => (previous !== undefined && sameBox(previous, next) ? previous : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(canvas);
    window.addEventListener("resize", measure);
    let frame = 0;
    let tries = 0;
    const check = (): void => {
      measure();
      tries += 1;
      if (tries < 30 && (canvas.offsetWidth === 0 || canvas.offsetHeight === 0)) frame = requestAnimationFrame(check);
    };
    frame = requestAnimationFrame(check);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [canvasRef]);
  return box;
}

function withPosition(control: GameControl, position: GamePoint): GameControl {
  switch (control.kind) {
    case "tap":
      return { ...control, position };
    case "repeat_tap":
      return { ...control, position };
    case "swipe":
      return { ...control, position };
    case "mouse_look":
      return { ...control, position };
    case "joystick":
      return { ...control, position };
  }
}

function controlDiameter(control: GameControl, box: Box): number | undefined {
  const shorter = Math.min(box.width, box.height);
  if (control.kind === "joystick") return Math.max(12, control.radius * 2 * shorter);
  return undefined;
}

function rangeDiameter(control: GameControl, box: Box): number | undefined {
  if (control.kind !== "mouse_look") return undefined;
  const shorter = Math.min(box.width, box.height);
  return Math.max(12, control.maxRadius * 2 * shorter);
}

/** The editor overlay: drag controls to move them, drag a swipe end, and select a control to bind. */
function EditorLayer({
  box,
  game,
  canvasRef,
  rotation,
}: {
  box: Box;
  game: ScreenGameProps;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  rotation: QuarterTurn;
}) {
  const drag = useRef<{ id: string; part: "move" | "end"; pointerId: number } | undefined>(undefined);
  const toNormalized = (clientX: number, clientY: number): GamePoint | undefined => {
    const canvas = canvasRef.current;
    if (canvas === null) return undefined;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return undefined;
    const point = toVideoNormalized(clientX, clientY, rect, rotation);
    return { x: clamp01(point.x), y: clamp01(point.y) };
  };

  const onPointerDown = (
    event: ReactPointerEvent<HTMLButtonElement>,
    control: GameControl,
    part: "move" | "end",
  ): void => {
    event.stopPropagation();
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    game.onSelectControl(control.id);
    drag.current = { id: control.id, part, pointerId: event.pointerId };
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLButtonElement>): void => {
    const current = drag.current;
    if (current === undefined || current.pointerId !== event.pointerId) return;
    const at = toNormalized(event.clientX, event.clientY);
    if (at === undefined) return;
    const control = game.profile.controls.find((item) => item.id === current.id);
    if (control === undefined) return;
    if (current.part === "end" && control.kind === "swipe") {
      game.onUpdateControl({ ...control, to: at });
    } else {
      game.onUpdateControl(withPosition(control, at));
    }
  };

  const endDrag = (event: ReactPointerEvent<HTMLButtonElement>): void => {
    if (drag.current?.pointerId === event.pointerId) drag.current = undefined;
  };

  return (
    <div
      className="game-layer game-layer-editor"
      style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) game.onSelectControl(undefined);
      }}
    >
      {game.profile.controls.map((control) => {
        const left = control.position.x * box.width;
        const top = control.position.y * box.height;
        const selected = control.id === game.selectedControlId;
        const diameter = controlDiameter(control, box);
        const range = rangeDiameter(control, box);
        const sizeStyle =
          diameter === undefined
            ? undefined
            : { width: `${diameter}px`, height: `${diameter}px`, padding: 0, borderRadius: "50%" };
        const classes = [
          "game-control",
          control.kind,
          selected ? "selected" : "",
        ]
          .filter((item) => item !== "")
          .join(" ");
        const end =
          control.kind === "swipe"
            ? { x: control.to.x * box.width, y: control.to.y * box.height }
            : undefined;
        return (
          <Fragment key={control.id}>
            {range !== undefined && (
              <div
                className="game-range"
                style={{
                  left,
                  top,
                  width: `${range}px`,
                  height: `${range}px`,
                  transform: "translate(-50%, -50%)",
                }}
                aria-hidden="true"
              />
            )}
            {control.kind === "swipe" && end !== undefined && (
              <div
                className="game-swipe-line"
                style={{
                  left,
                  top,
                  width: `${Math.hypot(end.x - left, end.y - top)}px`,
                  transform: `rotate(${Math.atan2(end.y - top, end.x - left)}rad)`,
                }}
                aria-hidden="true"
              />
            )}
            <button
              type="button"
              className={classes}
              style={{ left, top, ...sizeStyle }}
              aria-label={`${control.label}, ${control.kind.replace("_", " ")}`}
              aria-pressed={selected}
              onPointerDown={(event) => onPointerDown(event, control, "move")}
              onPointerMove={onPointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
            >
              <span className="label">{control.label}</span>
            </button>
            {control.kind === "swipe" && end !== undefined && (
              <button
                type="button"
                className="game-swipe-end"
                style={{ left: end.x, top: end.y }}
                aria-label={`${control.label} swipe end`}
                onPointerDown={(event) => onPointerDown(event, control, "end")}
                onPointerMove={onPointerMove}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
              />
            )}
          </Fragment>
        );
      })}
    </div>
  );
}

interface HeldTouch {
  readonly pointerId: number;
  touchActive: boolean;
  lastX: number;
  lastY: number;
  nextRepeatAt: number;
  swipeStartAt: number;
  swipeDone: boolean;
  lookOffsetX: number;
  lookOffsetY: number;
}

function newHeldTouch(pointerId: number, x: number, y: number): HeldTouch {
  return {
    pointerId,
    touchActive: true,
    lastX: x,
    lastY: y,
    nextRepeatAt: 0,
    swipeStartAt: 0,
    swipeDone: false,
    lookOffsetX: 0,
    lookOffsetY: 0,
  };
}

function toVideoPoint(position: GamePoint, video: Size): { x: number; y: number } {
  return {
    x: Math.min(video.width - 1, Math.max(0, Math.round(position.x * video.width))),
    y: Math.min(video.height - 1, Math.max(0, Math.round(position.y * video.height))),
  };
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

function readGamepad(): GamepadLike | undefined {
  // Only the window in front plays, so a pop-out and the main window never both send a gamepad.
  if (typeof navigator.getGamepads !== "function" || !document.hasFocus()) return undefined;
  for (const pad of navigator.getGamepads()) {
    if (pad !== null && pad.connected) return pad;
  }
  return undefined;
}

/**
 * The play layer: maps keyboard and gamepad input to batched scrcpy touches.
 * Several controls can be held at once, each with its own scrcpy pointer id.
 */
function PlayLayer({
  box,
  serial,
  controls,
  rotation,
  canvasRef,
  phoneRef,
}: {
  box: Box;
  serial: string;
  controls: readonly GameControl[];
  rotation: QuarterTurn;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  phoneRef: RefObject<HTMLDivElement | null>;
}) {
  const [activeIds, setActiveIds] = useState<ReadonlySet<string>>(new Set());
  const [locked, setLocked] = useState(false);
  // A ref, so turning the picture never lifts fingers that are down.
  const turnRef = useRef(rotation);
  useEffect(() => {
    turnRef.current = rotation;
  }, [rotation]);

  useEffect(() => {
    const phone = phoneRef.current;
    if (phone === null) return;
    const keys = new Set<string>();
    const held = new Map<string, HeldTouch>();
    const pressedPrev = new Map<string, boolean>();
    const pending: GameTouch[] = [];
    const activeSet = new Set<string>();
    const boundKeys = new Set<string>();
    for (const control of controls) {
      for (const binding of control.bindings) {
        if (binding.type === "key") boundKeys.add(binding.code);
      }
    }
    const lookControl = controls.find((control): control is MouseLookControl => control.kind === "mouse_look");
    let gamepadLookPrev = false;
    let stopped = false;
    let frame = 0;
    setLocked(document.pointerLockElement === phone);
    const hidden = (): boolean => phone.closest("[hidden], [inert]") !== null;

    const markActive = (id: string, active: boolean): void => {
      const had = activeSet.has(id);
      if (active) activeSet.add(id);
      else activeSet.delete(id);
      if (had !== active && !stopped) setActiveIds(new Set(activeSet));
    };

    const videoSize = (): Size | undefined => {
      const canvas = canvasRef.current;
      if (canvas === null || canvas.width === 0 || canvas.height === 0) return undefined;
      return { width: canvas.width, height: canvas.height };
    };

    const allocatePointerId = (): number | undefined => {
      const used = new Set<number>();
      for (const item of held.values()) used.add(item.pointerId);
      for (let id = 0; id < POINTER_ID_COUNT; id += 1) {
        if (!used.has(id)) return id;
      }
      return undefined;
    };

    const queueTouch = (action: "down" | "move" | "up", x: number, y: number, pointerId: number): void => {
      pending.push({ action, x, y, pointerId });
    };

    const flush = (): void => {
      if (pending.length === 0) return;
      const batch = pending.splice(0, pending.length);
      window.ghosthands.sendGameInput(serial, batch);
    };

    const startTouch = (controlId: string, x: number, y: number, now: number): HeldTouch | undefined => {
      const pointerId = allocatePointerId();
      if (pointerId === undefined) return undefined;
      const item = newHeldTouch(pointerId, x, y);
      item.nextRepeatAt = now;
      item.swipeStartAt = now;
      held.set(controlId, item);
      queueTouch("down", x, y, pointerId);
      return item;
    };

    const releaseTouch = (controlId: string): void => {
      const item = held.get(controlId);
      if (item === undefined) return;
      if (item.touchActive) queueTouch("up", item.lastX, item.lastY, item.pointerId);
      held.delete(controlId);
    };

    const releaseAll = (): void => {
      for (const item of held.values()) {
        if (item.touchActive) queueTouch("up", item.lastX, item.lastY, item.pointerId);
      }
      held.clear();
      pressedPrev.clear();
      flush();
      if (activeSet.size > 0) {
        activeSet.clear();
        if (!stopped) setActiveIds(new Set());
      }
    };

    const requestLock = (): void => {
      if (document.pointerLockElement === phone) return;
      try {
        const result: unknown = phone.requestPointerLock();
        if (result instanceof Promise) void result.catch(() => undefined);
      } catch {
        // A browser can refuse pointer lock without a user gesture; the click still works.
      }
    };

    const onPointerLockChange = (): void => {
      const lockedNow = document.pointerLockElement === phone;
      setLocked(lockedNow);
      if (lookControl === undefined) return;
      if (lockedNow) {
        if (!held.has(lookControl.id)) {
          const size = videoSize();
          if (size !== undefined) {
            const anchor = toVideoPoint(lookControl.position, size);
            if (startTouch(lookControl.id, anchor.x, anchor.y, performance.now()) !== undefined) {
              markActive(lookControl.id, true);
            }
          }
        }
      } else {
        releaseTouch(lookControl.id);
        markActive(lookControl.id, false);
      }
    };

    const onMouseMove = (event: MouseEvent): void => {
      if (hidden() || document.pointerLockElement !== phone || lookControl === undefined) return;
      const item = held.get(lookControl.id);
      const size = videoSize();
      if (item === undefined || !item.touchActive || size === undefined) return;
      const maxRadius = lookControl.maxRadius * Math.min(size.width, size.height);
      const move = toVideoVector({ x: event.movementX, y: event.movementY }, turnRef.current);
      const step = accumulateMouseLook(
        { offsetX: item.lookOffsetX, offsetY: item.lookOffsetY },
        { dx: move.x, dy: move.y },
        { sensitivity: lookControl.sensitivity, maxRadius },
      );
      item.lookOffsetX = step.state.offsetX;
      item.lookOffsetY = step.state.offsetY;
      const point = mouseLookPoint(lookControl.position, step.state, size);
      queueTouch("move", point.x, point.y, item.pointerId);
      item.lastX = point.x;
      item.lastY = point.y;
    };

    const onKeyDown = (event: KeyboardEvent): void => {
      if (hidden() || isTypingTarget(event.target)) return;
      if (event.code === "Escape") {
        if (document.pointerLockElement === phone) {
          event.preventDefault();
          document.exitPointerLock();
        }
        return;
      }
      if (lookControl !== undefined) {
        const matchesLook = lookControl.bindings.some(
          (binding) => binding.type === "key" && binding.code === event.code,
        );
        if (matchesLook) {
          event.preventDefault();
          if (!event.repeat) {
            if (document.pointerLockElement === phone) document.exitPointerLock();
            else requestLock();
          }
          return;
        }
      }
      if (boundKeys.has(event.code)) {
        event.preventDefault();
        keys.add(event.code);
      }
    };

    const onKeyUp = (event: KeyboardEvent): void => {
      if (hidden()) return;
      if (boundKeys.has(event.code)) {
        if (!isTypingTarget(event.target)) event.preventDefault();
        keys.delete(event.code);
      }
    };

    const onBlur = (): void => {
      keys.clear();
      releaseAll();
    };

    const tick = (now: number): void => {
      if (stopped) return;
      if (hidden()) {
        if (keys.size > 0 || held.size > 0) {
          keys.clear();
          releaseAll();
        }
        frame = requestAnimationFrame(tick);
        return;
      }
      const gamepad = readGamepad();
      const size = videoSize();

      if (
        lookControl !== undefined &&
        document.pointerLockElement === phone &&
        size !== undefined &&
        !held.has(lookControl.id)
      ) {
        const anchor = toVideoPoint(lookControl.position, size);
        if (startTouch(lookControl.id, anchor.x, anchor.y, now) !== undefined) {
          markActive(lookControl.id, true);
        }
      }
      if (lookControl !== undefined && gamepad !== undefined) {
        const lookActive = lookControl.bindings.some((binding) => {
          if (binding.type === "gamepad_button") {
            const button = gamepad.buttons[binding.index];
            return button !== undefined && (button.pressed || (button.value ?? 0) > 0.5);
          }
          if (binding.type === "gamepad_axis") {
            const value = gamepad.axes[binding.index];
            if (value === undefined) return false;
            return binding.direction === "positive" ? value > 0.5 : value < -0.5;
          }
          return false;
        });
        if (lookActive && !gamepadLookPrev) {
          if (document.pointerLockElement === phone) document.exitPointerLock();
          else requestLock();
        }
        gamepadLookPrev = lookActive;
      }

      if (size !== undefined) {
        for (const control of controls) {
          if (control.kind === "mouse_look") continue;
          if (control.kind === "joystick") {
            const vector = toVideoVector(joystickVectorFromBindings(control.bindings, keys, gamepad), turnRef.current);
            const pressed = Math.hypot(vector.x, vector.y) > control.deadZone;
            const item = held.get(control.id);
            if (pressed) {
              const point = joystickTouchPoint(control.position, control.radius, vector, size, control.deadZone);
              if (item === undefined) {
                if (startTouch(control.id, point.x, point.y, now) !== undefined) markActive(control.id, true);
              } else if (
                item.touchActive &&
                (Math.abs(point.x - item.lastX) > 0.5 || Math.abs(point.y - item.lastY) > 0.5)
              ) {
                queueTouch("move", point.x, point.y, item.pointerId);
                item.lastX = point.x;
                item.lastY = point.y;
              }
            } else if (item !== undefined) {
              releaseTouch(control.id);
              markActive(control.id, false);
            }
            continue;
          }

          const pressed = activationActive(control.bindings, keys, gamepad);
          const previous = pressedPrev.get(control.id) ?? false;
          pressedPrev.set(control.id, pressed);
          const edgeDown = pressed && !previous;
          const edgeUp = !pressed && previous;
          const item = held.get(control.id);

          if (control.kind === "tap") {
            if (edgeDown) {
              const point = toVideoPoint(control.position, size);
              if (startTouch(control.id, point.x, point.y, now) !== undefined) markActive(control.id, true);
            } else if (edgeUp) {
              releaseTouch(control.id);
              markActive(control.id, false);
            }
          } else if (control.kind === "repeat_tap") {
            if (edgeDown) {
              const point = toVideoPoint(control.position, size);
              const started = startTouch(control.id, point.x, point.y, now);
              if (started !== undefined) {
                started.nextRepeatAt = now + control.intervalMs;
                markActive(control.id, true);
              }
            } else if (edgeUp) {
              releaseTouch(control.id);
              markActive(control.id, false);
            } else if (
              pressed &&
              item !== undefined &&
              item.touchActive &&
              now >= item.nextRepeatAt
            ) {
              queueTouch("up", item.lastX, item.lastY, item.pointerId);
              queueTouch("down", item.lastX, item.lastY, item.pointerId);
              item.nextRepeatAt = now + control.intervalMs;
            }
          } else if (control.kind === "swipe") {
            if (edgeDown) {
              const start = toVideoPoint(control.position, size);
              const started = startTouch(control.id, start.x, start.y, now);
              if (started !== undefined) {
                started.swipeStartAt = now;
                started.swipeDone = false;
                markActive(control.id, true);
              }
            }
            if (edgeUp) {
              releaseTouch(control.id);
              markActive(control.id, false);
            } else if (pressed && item !== undefined && item.touchActive && !item.swipeDone) {
              const progress = Math.min(1, Math.max(0, (now - item.swipeStartAt) / control.durationMs));
              const point = swipePoint(control.position, control.to, progress, size);
              if (Math.abs(point.x - item.lastX) > 0.5 || Math.abs(point.y - item.lastY) > 0.5) {
                queueTouch("move", point.x, point.y, item.pointerId);
                item.lastX = point.x;
                item.lastY = point.y;
              }
              if (progress >= 1) {
                queueTouch("up", item.lastX, item.lastY, item.pointerId);
                item.touchActive = false;
                item.swipeDone = true;
              }
            }
          }
        }
      }
      flush();
      frame = requestAnimationFrame(tick);
    };

    document.addEventListener("pointerlockchange", onPointerLockChange);
    document.addEventListener("mousemove", onMouseMove);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("blur", onBlur);
    frame = requestAnimationFrame(tick);

    return () => {
      stopped = true;
      cancelAnimationFrame(frame);
      document.removeEventListener("pointerlockchange", onPointerLockChange);
      document.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("blur", onBlur);
      if (document.pointerLockElement === phone) document.exitPointerLock();
      releaseAll();
      setActiveIds(new Set());
      setLocked(false);
    };
  }, [serial, controls, canvasRef, phoneRef]);

  const hasLook = controls.some((control) => control.kind === "mouse_look");

  return (
    <div
      className="game-layer game-layer-play"
      style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
      onPointerDown={(event) => {
        if (event.pointerType === "mouse" && event.button !== 0) return;
        if (!hasLook) return;
        const phone = phoneRef.current;
        if (phone === null || document.pointerLockElement === phone) return;
        try {
          const result: unknown = phone.requestPointerLock();
          if (result instanceof Promise) void result.catch(() => undefined);
        } catch {
          // Ignore a refused pointer lock; the next click tries again.
        }
      }}
    >
      {controls.map((control) => {
        const left = control.position.x * box.width;
        const top = control.position.y * box.height;
        const diameter = controlDiameter(control, box);
        const range = rangeDiameter(control, box);
        const sizeStyle =
          diameter === undefined
            ? undefined
            : { width: `${diameter}px`, height: `${diameter}px`, padding: 0, borderRadius: "50%" };
        const classes = ["game-control", control.kind, activeIds.has(control.id) ? "active" : ""]
          .filter((item) => item !== "")
          .join(" ");
        const end =
          control.kind === "swipe" ? { x: control.to.x * box.width, y: control.to.y * box.height } : undefined;
        return (
          <Fragment key={control.id}>
            {range !== undefined && (
              <div
                className="game-range"
                style={{
                  left,
                  top,
                  width: `${range}px`,
                  height: `${range}px`,
                  transform: "translate(-50%, -50%)",
                }}
                aria-hidden="true"
              />
            )}
            {control.kind === "swipe" && end !== undefined && (
              <div
                className="game-swipe-line"
                style={{
                  left,
                  top,
                  width: `${Math.hypot(end.x - left, end.y - top)}px`,
                  transform: `rotate(${Math.atan2(end.y - top, end.x - left)}rad)`,
                }}
                aria-hidden="true"
              />
            )}
            <div className={classes} style={{ left, top, ...sizeStyle }}>
              <span className="label">{control.label}</span>
            </div>
          </Fragment>
        );
      })}
      {hasLook && (
        <p className="game-lock-hint small" role="status">
          {locked ? "Mouse locked. Esc or the bound key releases it." : "Click the screen to lock the mouse. Esc releases it."}
        </p>
      )}
    </div>
  );
}

/** The Games mode overlay inside a device's screen. Agent cursors stay above it. */
export function GameOverlay({
  serial,
  canvasRef,
  phoneRef,
  game,
  rotation = 0,
}: {
  serial: string;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  phoneRef: RefObject<HTMLDivElement | null>;
  game: ScreenGameProps;
  rotation?: QuarterTurn;
}) {
  const box = useCanvasBox(canvasRef);
  if (box === undefined || box.width <= 0 || box.height <= 0) return null;
  return game.editing ? (
    <EditorLayer box={box} game={game} canvasRef={canvasRef} rotation={rotation} />
  ) : (
    <PlayLayer
      box={box}
      serial={serial}
      controls={game.profile.controls}
      rotation={rotation}
      canvasRef={canvasRef}
      phoneRef={phoneRef}
    />
  );
}
