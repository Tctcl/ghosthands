import type { Point, Size } from "../../shared/geometry.js";

export interface TimedPoint extends Point {
  /** Milliseconds after the gesture starts. */
  readonly at: number;
}

/** Points along a straight line from `from` to `to`, one per step, ending exactly at `to`. */
export function linePath(from: Point, to: Point, durationMs: number, stepMs = 16): TimedPoint[] {
  const steps = Math.max(1, Math.round(durationMs / stepMs));
  const points: TimedPoint[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    points.push({ x: Math.round(from.x + (to.x - from.x) * t), y: Math.round(from.y + (to.y - from.y) * t), at: Math.round(durationMs * t) });
  }
  return points;
}

export const SCROLL_DIRECTIONS = ["up", "down", "left", "right"] as const;
export type ScrollDirection = (typeof SCROLL_DIRECTIONS)[number];
export const SCROLL_AMOUNTS = ["small", "page"] as const;
export type ScrollAmount = (typeof SCROLL_AMOUNTS)[number];
export const SCROLL_DURATION_MS = 300;

export interface ScrollSwipe {
  readonly from: Point;
  readonly to: Point;
}

function clampPoint(point: Point, screen: Size): Point {
  return {
    x: Math.min(Math.max(Math.round(point.x), 0), Math.max(0, screen.width - 1)),
    y: Math.min(Math.max(Math.round(point.y), 0), Math.max(0, screen.height - 1)),
  };
}

/**
 * Finger gesture for scrolling content. `direction` is the way the content moves:
 * "down" shows what is below, so the finger swipes up. The swipe starts at the
 * screen centre or `at`, and both endpoints stay inside `screen`.
 */
export function scrollGesture(
  direction: ScrollDirection,
  amount: ScrollAmount,
  screen: Size,
  at?: Point,
): ScrollSwipe {
  const from = clampPoint(at ?? { x: screen.width / 2, y: screen.height / 2 }, screen);
  const fraction = amount === "page" ? 0.6 : 0.25;
  const horizontal = direction === "left" || direction === "right";
  const distance = (horizontal ? screen.width : screen.height) * fraction;
  let dx = 0;
  let dy = 0;
  switch (direction) {
    case "up":
      dy = distance;
      break;
    case "down":
      dy = -distance;
      break;
    case "left":
      dx = distance;
      break;
    case "right":
      dx = -distance;
      break;
  }
  return { from, to: clampPoint({ x: from.x + dx, y: from.y + dy }, screen) };
}

/** Android key names agents may press, and their key codes. */
export const AGENT_KEYS = {
  back: 4,
  home: 3,
  recents: 187,
  enter: 66,
  backspace: 67,
  delete: 112,
  tab: 61,
  escape: 111,
  up: 19,
  down: 20,
  left: 21,
  right: 22,
  page_up: 92,
  page_down: 93,
  move_home: 122,
  move_end: 123,
  search: 84,
  menu: 82,
} as const;

export type AgentKey = keyof typeof AGENT_KEYS;
export const AGENT_KEY_NAMES = Object.keys(AGENT_KEYS) as [AgentKey, ...AgentKey[]];

/** Plain printable ASCII (0x20-0x7E), which scrcpy text injection handles reliably. */
function isPlainAscii(text: string): boolean {
  return /^[\x20-\x7E]*$/.test(text);
}

/**
 * Splits text on any line break when every line is plain ASCII, so it can be typed with
 * Enter keys between lines. Returns undefined when the text still needs the clipboard.
 */
export function plainAsciiLines(text: string): string[] | undefined {
  const lines = text.split(/\r\n|\r|\n/);
  return lines.every((line) => isPlainAscii(line)) ? lines : undefined;
}
