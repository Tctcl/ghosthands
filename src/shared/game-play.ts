import { z } from "zod";
import {
  GAME_CONTROL_LABELS,
  joystickTouchPoint,
  mouseLookPoint,
  swipePoint,
  type GameControl,
  type GameProfile,
  type GameVector,
} from "./games.js";
import type { Point, Size } from "./geometry.js";

/** Fingers an agent or macro may have down at the same time. */
export const MAX_GAME_FINGERS = 5;
/** The longest one call or macro step may take. */
export const MAX_GAME_PLAY_MS = 30_000;
export const MAX_GAME_MOVES = 20;

export const GAME_PLAY_DIRECTIONS = [
  "up",
  "down",
  "left",
  "right",
  "up_left",
  "up_right",
  "down_left",
  "down_right",
] as const;

const vectorSchema = z.object({ x: z.number().min(-1).max(1), y: z.number().min(-1).max(1) }).strict();
export const gamePlayDirectionSchema = z.union([z.enum(GAME_PLAY_DIRECTIONS), vectorSchema]);
export type GamePlayDirection = z.infer<typeof gamePlayDirectionSchema>;

/** One use of a control from the phone's game controls. */
export const gameMoveSchema = z
  .object({
    /** The control's label or id. */
    control: z.string().trim().min(1).max(80),
    /** Where a joystick or mouse look goes. */
    direction: gamePlayDirectionSchema.optional(),
    /** How long the control is held, or how long a swipe takes. */
    holdMs: z.number().int().min(30).max(MAX_GAME_PLAY_MS).optional(),
    /** Milliseconds after the start, so moves can overlap or follow each other. */
    startMs: z.number().int().min(0).max(MAX_GAME_PLAY_MS).optional(),
  })
  .strict();
export type GameMove = z.infer<typeof gameMoveSchema>;
export const gameMoveListSchema = z.array(gameMoveSchema).min(1).max(MAX_GAME_MOVES);

/** "Left stick up, Jump" for step lists and the activity log. */
export function describeGameMoves(moves: readonly GameMove[]): string {
  return moves
    .map(({ control, direction, holdMs }) => {
      const where =
        direction === undefined
          ? ""
          : typeof direction === "string"
            ? ` ${direction.replace("_", " ")}`
            : ` ${Math.round(direction.x * 100)}, ${Math.round(direction.y * 100)}`;
      return `${control}${where}${holdMs === undefined ? "" : ` for ${holdMs} ms`}`;
    })
    .join(", ");
}

export interface PlannedTouch {
  readonly at: number;
  readonly action: "down" | "move" | "up";
  readonly x: number;
  readonly y: number;
  /** Index of the move this finger belongs to. */
  readonly move: number;
  /** 0 to MAX_GAME_FINGERS - 1. */
  readonly finger: number;
}

/** What to draw when a move starts, so the user sees every finger. */
export interface PlannedCursor {
  readonly at: number;
  readonly kind: "tap" | "long_press" | "swipe";
  readonly points: readonly Point[];
  readonly durationMs: number;
  readonly label: string;
}

export interface GamePlan {
  readonly touches: readonly PlannedTouch[];
  readonly cursors: readonly PlannedCursor[];
  readonly durationMs: number;
}

const TAP_MS = 60;
const REPEAT_MS = 1000;
const STICK_MS = 500;
const LOOK_MS = 300;
const FRAME_MS = 16;

function vectorOf(direction: GamePlayDirection): GameVector {
  if (typeof direction !== "string") return direction;
  const y = direction.startsWith("up") ? -1 : direction.startsWith("down") ? 1 : 0;
  const x = direction.endsWith("left") ? -1 : direction.endsWith("right") ? 1 : 0;
  const scale = x !== 0 && y !== 0 ? Math.SQRT1_2 : 1;
  return { x: x * scale, y: y * scale };
}

function findControl(profile: GameProfile, name: string): GameControl {
  const wanted = name.toLocaleLowerCase();
  const found =
    profile.controls.find((control) => control.id === name) ??
    profile.controls.find((control) => control.label.toLocaleLowerCase() === wanted);
  if (found !== undefined) return found;
  const known = profile.controls.map((control) => control.label).join(", ");
  throw new Error(
    known === ""
      ? `${profile.name} has no controls yet. Ask the user to add some in Game controls.`
      : `${profile.name} has no control named ${name}. It has: ${known}.`,
  );
}

type RawTouch = Omit<PlannedTouch, "finger" | "move">;

function along(at: number, durationMs: number, point: (progress: number) => Point): RawTouch[] {
  const steps = Math.max(1, Math.round(durationMs / FRAME_MS));
  return Array.from({ length: steps + 1 }, (_unused, index) => ({
    at: at + Math.round((durationMs * index) / steps),
    action: index === 0 ? "down" : "move",
    ...point(index / steps),
  }));
}

/** The touches of one move, from finger down to finger up. */
function touchesFor(control: GameControl, move: GameMove, video: Size): { touches: RawTouch[]; cursor: Omit<PlannedCursor, "label"> } {
  const at = move.startMs ?? 0;
  const anchor = swipePoint(control.position, control.position, 0, video);
  const needsDirection = control.kind === "joystick" || control.kind === "mouse_look";
  if (needsDirection && move.direction === undefined) {
    throw new Error(`${control.label} is a ${GAME_CONTROL_LABELS[control.kind].toLowerCase()}. Give a direction such as up or left.`);
  }
  if (!needsDirection && move.direction !== undefined) {
    throw new Error(`${control.label} has no direction. Leave direction out.`);
  }
  const vector = move.direction === undefined ? { x: 0, y: 0 } : vectorOf(move.direction);
  switch (control.kind) {
    case "tap": {
      const hold = move.holdMs ?? TAP_MS;
      return {
        touches: [
          { at, action: "down", ...anchor },
          { at: at + hold, action: "up", ...anchor },
        ],
        cursor: { at, kind: hold >= 400 ? "long_press" : "tap", points: [anchor], durationMs: hold >= 400 ? hold : 0 },
      };
    }
    case "repeat_tap": {
      const hold = move.holdMs ?? REPEAT_MS;
      const press = Math.min(TAP_MS, Math.floor(control.intervalMs / 2));
      const touches: RawTouch[] = [];
      for (let offset = 0; offset === 0 || offset + press <= hold; offset += control.intervalMs) {
        touches.push({ at: at + offset, action: "down", ...anchor }, { at: at + offset + press, action: "up", ...anchor });
      }
      return { touches, cursor: { at, kind: "long_press", points: [anchor], durationMs: hold } };
    }
    case "swipe": {
      const duration = move.holdMs ?? control.durationMs;
      const end = swipePoint(control.position, control.to, 1, video);
      return {
        touches: [
          ...along(at, duration, (progress) => swipePoint(control.position, control.to, progress, video)),
          { at: at + duration, action: "up", ...end },
        ],
        cursor: { at, kind: "swipe", points: [anchor, end], durationMs: duration },
      };
    }
    case "joystick": {
      const hold = move.holdMs ?? STICK_MS;
      const point = (progress: number): Point =>
        joystickTouchPoint(control.position, control.radius, { x: vector.x * progress, y: vector.y * progress }, video);
      const end = point(1);
      return {
        touches: [...along(at, Math.min(48, hold), point), { at: at + hold, action: "up", ...end }],
        cursor: { at, kind: "swipe", points: [anchor, end], durationMs: hold },
      };
    }
    case "mouse_look": {
      const duration = move.holdMs ?? LOOK_MS;
      const reach = control.maxRadius * Math.min(video.width, video.height);
      const point = (progress: number): Point =>
        mouseLookPoint(control.position, { offsetX: vector.x * reach * progress, offsetY: vector.y * reach * progress }, video);
      const end = point(1);
      return {
        touches: [...along(at, duration, point), { at: at + duration, action: "up", ...end }],
        cursor: { at, kind: "swipe", points: [anchor, end], durationMs: duration },
      };
    }
  }
}

/** Refuses controls placed for the other way up, since every position would be wrong. */
function assertOrientation(profile: GameProfile, video: Size): void {
  const wanted = profile.orientation;
  if (wanted === undefined || wanted === "auto") return;
  const landscape = wanted.startsWith("landscape");
  if (landscape === video.width > video.height) return;
  throw new Error(`These controls are for ${landscape ? "landscape" : "portrait"}. Turn the screen with set_orientation first.`);
}

/** Turns moves into touches in time order, each with a free finger. Throws with what to change. */
export function planGameMoves(profile: GameProfile, moves: readonly GameMove[], video: Size): GamePlan {
  assertOrientation(profile, video);
  const cursors: PlannedCursor[] = [];
  const spans: { readonly start: number; readonly end: number; readonly finger: number }[] = [];
  const touches: PlannedTouch[] = [];
  const planned = moves
    .map((move, index) => {
      const control = findControl(profile, move.control);
      return { index, control, ...touchesFor(control, move, video) };
    })
    .toSorted((a, b) => a.cursor.at - b.cursor.at);
  for (const { index, control, touches: own, cursor } of planned) {
    const start = cursor.at;
    const end = own.at(-1)?.at ?? start;
    if (end > MAX_GAME_PLAY_MS) throw new Error("That takes longer than 30 seconds. Split it into several calls.");
    const busy = new Set(spans.filter((span) => span.end >= start).map((span) => span.finger));
    const finger = Array.from({ length: MAX_GAME_FINGERS }, (_unused, slot) => slot).find((slot) => !busy.has(slot));
    if (finger === undefined) throw new Error(`Only ${MAX_GAME_FINGERS} controls can be held at once. Start some of them later.`);
    spans.push({ start, end, finger });
    cursors.push({ ...cursor, label: control.label });
    for (const touch of own) touches.push({ ...touch, move: index, finger });
  }
  // The sort is stable, so each finger's own order stays.
  const ordered = touches.toSorted((a, b) => a.at - b.at);
  return { touches: ordered, cursors, durationMs: ordered.at(-1)?.at ?? 0 };
}
