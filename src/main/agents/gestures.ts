import type { Point } from "../../shared/geometry.js";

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
