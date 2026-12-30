import {
  AGENT_COLORS,
  CURSOR_FACE_SHAPES,
  CURSOR_HAT_SHAPES,
  CURSOR_MARK_HEIGHT,
  CURSOR_MARK_WIDTH,
  CURSOR_VIEWBOX,
  GHOST_SHAPES,
  ON_AGENT_COLOR,
  agentColor,
  type CursorShape,
  type CursorShapePaint,
} from "../../../src/shared/cursor-shape.js";
import type { CursorFace, CursorHat, CursorLook } from "../../../src/shared/cursors.js";

export interface CursorPlace {
  readonly x: number;
  readonly y: number;
}

type PopoverElement = HTMLElement;

interface CursorState {
  readonly host: PopoverElement;
  readonly cursor: HTMLDivElement;
  readonly mark: SVGElement;
  readonly label: HTMLSpanElement;
  color: string;
  face: CursorFace;
  hat: CursorHat;
  x: number | undefined;
  y: number | undefined;
}

let state: CursorState | undefined;
let leaving: ReturnType<typeof setTimeout> | undefined;

const SVG_NS = "http://www.w3.org/2000/svg";
const DEFAULT_COLOR = AGENT_COLORS[0];
const DARK_INK = ON_AGENT_COLOR;

function safeColor(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) return DEFAULT_COLOR;
  if (typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("color", trimmed)) return trimmed;
  return DEFAULT_COLOR;
}

function reducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function svgElement(tag: string): SVGElement {
  return document.createElementNS(SVG_NS, tag);
}

function paintValue(color: CursorShapePaint): string {
  if (color === "none") return "none";
  if (color === "ink") return DARK_INK;
  return agentColor(color.slot);
}

function setPaint(element: SVGElement, shape: CursorShape): void {
  if (shape.kind === "group") {
    if (shape.className !== undefined) element.setAttribute("class", shape.className);
    return;
  }
  if (shape.fill !== undefined) element.setAttribute("fill", paintValue(shape.fill));
  if (shape.stroke !== undefined) element.setAttribute("stroke", paintValue(shape.stroke));
  if (shape.strokeWidth !== undefined) element.setAttribute("stroke-width", String(shape.strokeWidth));
  if (shape.strokeLinecap !== undefined) element.setAttribute("stroke-linecap", shape.strokeLinecap);
  if (shape.strokeLinejoin !== undefined) element.setAttribute("stroke-linejoin", shape.strokeLinejoin);
  if (shape.transform !== undefined) element.setAttribute("transform", shape.transform);
  if (shape.className !== undefined) element.setAttribute("class", shape.className);
}

function shapeElement(shape: CursorShape): SVGElement {
  if (shape.kind === "group") {
    const group = svgElement("g");
    setPaint(group, shape);
    for (const child of shape.children) group.append(shapeElement(child));
    return group;
  }
  const element = svgElement(shape.kind);
  setPaint(element, shape);
  switch (shape.kind) {
    case "path":
      element.setAttribute("d", shape.d);
      break;
    case "rect":
      element.setAttribute("x", String(shape.x));
      element.setAttribute("y", String(shape.y));
      element.setAttribute("width", String(shape.width));
      element.setAttribute("height", String(shape.height));
      if (shape.rx !== undefined) element.setAttribute("rx", String(shape.rx));
      break;
    case "circle":
      element.setAttribute("cx", String(shape.cx));
      element.setAttribute("cy", String(shape.cy));
      element.setAttribute("r", String(shape.r));
      break;
    case "ellipse":
      element.setAttribute("cx", String(shape.cx));
      element.setAttribute("cy", String(shape.cy));
      element.setAttribute("rx", String(shape.rx));
      element.setAttribute("ry", String(shape.ry));
      break;
  }
  return element;
}

function appendGroup(mark: SVGElement, className: string, shapes: readonly CursorShape[]): void {
  const group = svgElement("g");
  group.setAttribute("class", className);
  for (const shape of shapes) group.append(shapeElement(shape));
  mark.append(group);
}

function drawMark(current: CursorState, color: string, look: CursorLook): void {
  current.mark.replaceChildren();
  appendGroup(current.mark, "outline", GHOST_SHAPES);
  const fill = svgElement("g");
  fill.setAttribute("fill", color);
  for (const shape of GHOST_SHAPES) fill.append(shapeElement(shape));
  current.mark.append(fill);
  appendGroup(current.mark, "eyes", CURSOR_FACE_SHAPES[look.face]);
  if (look.hat !== "none") appendGroup(current.mark, "hat", CURSOR_HAT_SHAPES[look.hat]);
  current.color = color;
  current.face = look.face;
  current.hat = look.hat;
}

function createState(): CursorState {
  const host: PopoverElement = document.createElement("div");
  host.setAttribute("popover", "manual");
  host.setAttribute("aria-hidden", "true");
  host.style.setProperty("position", "fixed", "important");
  host.style.setProperty("inset", "0", "important");
  host.style.setProperty("margin", "0", "important");
  host.style.setProperty("padding", "0", "important");
  host.style.setProperty("border", "0", "important");
  host.style.setProperty("width", "100vw", "important");
  host.style.setProperty("height", "100vh", "important");
  host.style.setProperty("max-width", "none", "important");
  host.style.setProperty("max-height", "none", "important");
  host.style.setProperty("background", "transparent", "important");
  host.style.setProperty("overflow", "visible", "important");
  host.style.setProperty("pointer-events", "none", "important");
  host.style.setProperty("user-select", "none", "important");

  const shadow = host.attachShadow({ mode: "closed" });
  const style = document.createElement("style");
  style.textContent = `
    :host { all: initial; pointer-events: none; }
    .ghosthands-cursor {
      position: fixed; left: 0; top: 0; pointer-events: none; user-select: none;
      will-change: transform; transform: translate(-100px, -100px);
    }
    .ghosthands-body {
      display: flex; align-items: flex-start; gap: 4px;
      transform: translate(-7px, -2px); transform-origin: 7px 2px;
    }
    .ghosthands-mark {
      display: block; width: ${CURSOR_MARK_WIDTH}px; height: ${CURSOR_MARK_HEIGHT}px;
      overflow: visible; transform-origin: 30% 10%;
      animation: ghosthands-float 2.6s ease-in-out infinite alternate;
      filter: drop-shadow(0 0 6px rgba(15, 17, 21, 0.5));
    }
    .ghosthands-mark .outline { fill: ${DARK_INK}; stroke: ${DARK_INK}; stroke-width: 7; stroke-linejoin: round; }
    .ghosthands-mark .eyes { fill: ${DARK_INK}; }
    .ghosthands-mark .eyes .line { fill: none; stroke: ${DARK_INK}; stroke-width: 2.6; stroke-linecap: round; }
    .ghosthands-mark .blink {
      transform-box: fill-box; transform-origin: center; animation: ghosthands-blink 4.8s infinite;
    }
    .ghosthands-mark .hat {
      transform: rotate(14deg); transform-box: fill-box; transform-origin: center bottom;
      stroke: ${DARK_INK}; stroke-width: 2; stroke-linejoin: round;
    }
    @keyframes ghosthands-float { from { translate: 0 0; } to { translate: 0 1.5px; } }
    @keyframes ghosthands-blink { 0%, 95%, 100% { transform: scaleY(1); } 97.5% { transform: scaleY(0.1); } }
    .ghosthands-label {
      margin-top: 12px; display: none; white-space: nowrap; pointer-events: none; user-select: none;
      font-family: "Geist Mono Variable", ui-monospace, Consolas, monospace; font-size: 11px; line-height: 16px;
      font-weight: 500; letter-spacing: 0.06em; text-transform: uppercase;
      padding: 1px 8px; border-radius: 999px; color: ${DARK_INK};
      box-shadow: 0 0 0 1px ${DARK_INK};
    }
    @media (prefers-reduced-motion: reduce) {
      .ghosthands-mark, .ghosthands-mark .blink { animation: none; }
    }
  `;
  const cursor = document.createElement("div");
  cursor.className = "ghosthands-cursor";
  cursor.setAttribute("aria-hidden", "true");
  const body = document.createElement("div");
  body.className = "ghosthands-body";
  body.setAttribute("aria-hidden", "true");
  const mark = svgElement("svg");
  mark.setAttribute("class", "ghosthands-mark");
  mark.setAttribute("width", String(CURSOR_MARK_WIDTH));
  mark.setAttribute("height", String(CURSOR_MARK_HEIGHT));
  mark.setAttribute("viewBox", CURSOR_VIEWBOX);
  mark.setAttribute("aria-hidden", "true");
  const label = document.createElement("span");
  label.className = "ghosthands-label";
  label.setAttribute("aria-hidden", "true");
  label.style.background = DEFAULT_COLOR;
  label.style.color = DARK_INK;
  body.append(mark, label);
  cursor.append(body);
  shadow.append(style, cursor);
  document.documentElement.append(host);
  try {
    if (typeof host.showPopover === "function") host.showPopover();
  } catch {
    host.style.setProperty("z-index", "2147483647", "important");
  }
  return {
    host,
    cursor,
    mark,
    label,
    color: "",
    face: "normal",
    hat: "none",
    x: undefined,
    y: undefined,
  };
}

function ensureState(): CursorState {
  if (state !== undefined && state.host.isConnected) return state;
  const place = { x: state?.x, y: state?.y };
  if (state !== undefined) {
    try {
      state.host.remove();
    } catch {
      // Already gone.
    }
  }
  state = createState();
  Object.assign(state, place);
  return state;
}

/** Where the cursor is on the screen right now, also in the middle of a move. */
function whereNow({ cursor, x, y }: CursorState): CursorPlace | undefined {
  if (x === undefined || y === undefined) return undefined;
  try {
    const { e, f } = new DOMMatrixReadOnly(getComputedStyle(cursor).transform);
    return { x: e, y: f };
  } catch {
    return { x, y };
  }
}

function glide({ cursor }: CursorState, from: CursorPlace, to: CursorPlace): void {
  for (const animation of cursor.getAnimations?.() ?? []) animation.cancel();
  const transform = `translate(${to.x}px, ${to.y}px)`;
  cursor.style.transform = transform;
  const distance = Math.hypot(to.x - from.x, to.y - from.y);
  if (distance < 1 || reducedMotion() || typeof cursor.animate !== "function") return;
  // Most of the way is done early, so the cursor is there when the click happens.
  cursor.animate([{ transform: `translate(${from.x}px, ${from.y}px)` }, { transform }], {
    duration: Math.round(Math.min(420, 180 + distance * 0.3)),
    easing: "cubic-bezier(0.22, 1, 0.36, 1)",
  });
}

const below = (x: number): CursorPlace => ({ x, y: (globalThis.innerHeight ?? 800) + 60 });

/** With `still` the cursor is put back on a new page of the same tab, where it was on the one before. */
export function applyCursor(at: CursorPlace, labelText: string, colorValue: string, look?: CursorLook, still = false): void {
  if (still && state !== undefined && state.host.isConnected && leaving === undefined) return;
  clearTimeout(leaving);
  leaving = undefined;
  const current = ensureState();
  const color = safeColor(colorValue);
  const wanted: CursorLook = { hat: look?.hat ?? "none", face: look?.face ?? "normal" };
  if (current.color !== color || current.face !== wanted.face || current.hat !== wanted.hat) {
    drawMark(current, color, wanted);
  }
  // It comes in from the edge once, and then only ever moves.
  const from = still ? at : (whereNow(current) ?? below(at.x));
  glide(current, from, at);
  current.x = at.x;
  current.y = at.y;
  current.label.style.background = color;
  current.label.style.color = DARK_INK;
  const text = labelText.slice(0, 200);
  current.label.textContent = text;
  current.label.style.display = text.length > 0 ? "block" : "none";
}

/** The agent is done: the cursor moves off the page. */
export function leaveCursor(): void {
  const from = state === undefined ? undefined : whereNow(state);
  if (state === undefined || from === undefined || reducedMotion()) return clearCursor();
  glide(state, from, below(from.x));
  clearTimeout(leaving);
  leaving = setTimeout(clearCursor, 420);
}

/** Gone at once, for a page that ends. */
export function clearCursor(): void {
  clearTimeout(leaving);
  leaving = undefined;
  if (state === undefined) return;
  try {
    if (typeof state.host.hidePopover === "function") state.host.hidePopover();
  } catch {
    // Not open.
  }
  state.host.remove();
  state = undefined;
}
