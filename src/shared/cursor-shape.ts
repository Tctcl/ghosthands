import type { CursorFace, CursorHat } from "./cursors.js";

/** The dark theme's --agent-1 to --agent-6 values, and the outline and ink of every cursor. */
export const AGENT_COLORS = ["#7cf2c4", "#ffc65c", "#ff8fb8", "#7cc8ff", "#c0a8ff", "#c5e86c"] as const;
export const ON_AGENT_COLOR = "#0f1115";

/** The colour of a slot, or mint when the slot is not one of the six. */
export function agentColor(slot: number): string {
  return AGENT_COLORS[slot - 1] ?? AGENT_COLORS[0];
}

/** The mark's box, its viewBox and where the pointing finger tip sits inside the box. */
export const CURSOR_MARK_WIDTH = 24;
export const CURSOR_MARK_HEIGHT = 32.5;
export const CURSOR_VIEWBOX = "10 1 45 61";
export const CURSOR_TIP_X = 7;
export const CURSOR_TIP_Y = 2;

export type CursorShapePaint = "none" | "ink" | { readonly slot: number };

export interface CursorShapeStyle {
  readonly fill?: CursorShapePaint;
  readonly stroke?: CursorShapePaint;
  readonly strokeWidth?: number;
  readonly strokeLinecap?: "round";
  readonly strokeLinejoin?: "round";
  readonly transform?: string;
  readonly className?: string;
}

export type CursorShape =
  | ({ readonly kind: "path"; readonly d: string } & CursorShapeStyle)
  | ({ readonly kind: "rect"; readonly x: number; readonly y: number; readonly width: number; readonly height: number; readonly rx?: number } & CursorShapeStyle)
  | ({ readonly kind: "circle"; readonly cx: number; readonly cy: number; readonly r: number } & CursorShapeStyle)
  | ({ readonly kind: "ellipse"; readonly cx: number; readonly cy: number; readonly rx: number; readonly ry: number } & CursorShapeStyle)
  | { readonly kind: "group"; readonly className?: string; readonly children: readonly CursorShape[] };

/** The ghost's body: finger, two bumps and the sheet with three scallops. */
export const GHOST_SHAPES: readonly CursorShape[] = [
  { kind: "rect", x: 20, y: 5, width: 10, height: 30, rx: 5 },
  { kind: "circle", cx: 37.5, cy: 22.5, r: 5.5 },
  { kind: "circle", cx: 46, cy: 27.5, r: 5 },
  { kind: "path", d: "M14 38A18 18 0 0 1 50 38V52A6 6 0 0 1 38 52A6 6 0 0 1 26 52A6 6 0 0 1 14 52Z" },
];

export const CURSOR_FACE_SHAPES: Readonly<Record<CursorFace, readonly CursorShape[]>> = {
  normal: [
    {
      kind: "group",
      className: "blink",
      children: [
        { kind: "ellipse", cx: 27, cy: 40, rx: 2.6, ry: 3.6 },
        { kind: "ellipse", cx: 37, cy: 40, rx: 2.6, ry: 3.6 },
      ],
    },
  ],
  happy: [{ kind: "path", className: "line", d: "M23.5 41.500q3.5-5 7 0M33.5 41.500q3.5-5 7 0" }],
  sleepy: [{ kind: "path", className: "line", d: "M23.5 40q3.5 3.5 7 0M33.5 40q3.5 3.5 7 0" }],
  wink: [
    { kind: "ellipse", cx: 27, cy: 40, rx: 2.6, ry: 3.6 },
    { kind: "path", className: "line", d: "M33.5 41.500q3.5-5 7 0" },
  ],
  love: [
    {
      kind: "path",
      d: "M27 44.500l-4.2-4.300a2.5 2.5 0 0 1 4.2-2.7 2.5 2.5 0 0 1 4.2 2.700zM37 44.500l-4.2-4.300a2.5 2.5 0 0 1 4.2-2.7 2.5 2.5 0 0 1 4.2 2.700z",
    },
  ],
  cool: [
    {
      kind: "path",
      d: "M20.5 36.500h23v3a4.7 4.7 0 0 1-9.5 1h-4a4.7 4.7 0 0 1-9.5-1z",
    },
  ],
};

export const CURSOR_HAT_SHAPES: Readonly<Record<CursorHat, readonly CursorShape[]>> = {
  none: [],
  crown: [{ kind: "path", d: "M33 21V8l5 5 5-8 5 8 5-5v13z", fill: { slot: 2 } }],
  party: [
    { kind: "path", d: "M34 21L43 1l9 20z", fill: { slot: 3 } },
    { kind: "path", d: "M39 10l8 2M36.5 16l13 3", fill: "none" },
    { kind: "circle", cx: 43, cy: 1, r: 3, fill: { slot: 2 } },
  ],
  bow: [
    { kind: "path", d: "M43 17L33 10v14zM43 17l10-7v14z", fill: { slot: 3 } },
    { kind: "circle", cx: 43, cy: 17, r: 3, fill: { slot: 3 } },
  ],
  flower: [
    ...[0, 72, 144, 216, 288].map(
      (turn): CursorShape => ({
        kind: "circle",
        cx: 43,
        cy: 10.5,
        r: 4.5,
        transform: `rotate(${turn} 43 16)`,
        fill: { slot: 4 },
      }),
    ),
    { kind: "circle", cx: 43, cy: 16, r: 3.5, fill: { slot: 2 } },
  ],
  halo: [
    { kind: "ellipse", cx: 43, cy: 10, rx: 10, ry: 4, fill: "none", strokeWidth: 6 },
    { kind: "ellipse", cx: 43, cy: 10, rx: 10, ry: 4, fill: "none", stroke: { slot: 2 }, strokeWidth: 3 },
  ],
  top_hat: [{ kind: "path", d: "M31 21h24v-4h-5V4H36v13h-5z", fill: { slot: 5 } }],
};
