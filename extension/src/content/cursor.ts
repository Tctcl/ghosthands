export interface CursorPlace {
  readonly x: number;
  readonly y: number;
}

type PopoverElement = HTMLElement;

interface CursorState {
  readonly host: PopoverElement;
  readonly cursor: HTMLDivElement;
  readonly label: HTMLSpanElement;
  readonly arrow: SVGPathElement;
}

let state: CursorState | undefined;

const DEFAULT_COLOR = "#7cf2c4";
const DARK_INK = "#0f1115";
const LIGHT_INK = "#ffffff";

function isDark(color: string): boolean {
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  if (match === null) return true;
  let hex = match[1] ?? "";
  if (hex.length === 3) hex = hex.split("").map((part) => part + part).join("");
  const red = Number.parseInt(hex.slice(0, 2), 16);
  const green = Number.parseInt(hex.slice(2, 4), 16);
  const blue = Number.parseInt(hex.slice(4, 6), 16);
  const luminance = (0.2126 * red + 0.7152 * green + 0.0722 * blue) / 255;
  return luminance < 0.55;
}

function safeColor(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) return DEFAULT_COLOR;
  if (typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("color", trimmed)) return trimmed;
  return DEFAULT_COLOR;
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
    .ghosthands-label {
      position: absolute; left: 18px; top: 20px; white-space: nowrap;
      font: 600 12px/1.2 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
      padding: 4px 7px; border-radius: 6px; pointer-events: none; user-select: none;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.35);
      display: none;
    }
  `;
  const cursor = document.createElement("div");
  cursor.className = "ghosthands-cursor";
  cursor.setAttribute("aria-hidden", "true");
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("width", "24");
  svg.setAttribute("height", "24");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.style.display = "block";
  svg.style.overflow = "visible";
  svg.style.filter = "drop-shadow(0 1px 2px rgba(0,0,0,0.45))";
  const arrow = document.createElementNS("http://www.w3.org/2000/svg", "path");
  arrow.setAttribute("d", "M3 2 L3 20 L8.2 15.2 L11.8 22 L15 20.4 L11.3 13.8 L18.5 13.5 Z");
  arrow.setAttribute("fill", DEFAULT_COLOR);
  arrow.setAttribute("stroke", DARK_INK);
  arrow.setAttribute("stroke-width", "1.6");
  arrow.setAttribute("stroke-linejoin", "round");
  svg.append(arrow);
  const label = document.createElement("span");
  label.className = "ghosthands-label";
  label.setAttribute("aria-hidden", "true");
  label.style.background = DEFAULT_COLOR;
  label.style.color = DARK_INK;
  cursor.append(svg, label);
  shadow.append(style, cursor);
  document.documentElement.append(host);
  try {
    if (typeof host.showPopover === "function") host.showPopover();
  } catch {
    host.style.setProperty("z-index", "2147483647", "important");
  }
  return { host, cursor, label, arrow };
}

function ensureState(): CursorState {
  if (state !== undefined && state.host.isConnected) return state;
  if (state !== undefined) {
    try {
      state.host.remove();
    } catch {
      // Already gone.
    }
  }
  state = createState();
  return state;
}

export function applyCursor(at: CursorPlace, labelText: string, colorValue: string): void {
  const current = ensureState();
  const color = safeColor(colorValue);
  current.cursor.style.transform = `translate(${Math.round(at.x)}px, ${Math.round(at.y)}px)`;
  current.arrow.setAttribute("fill", color);
  current.label.style.background = color;
  current.label.style.color = isDark(color) ? LIGHT_INK : DARK_INK;
  const text = labelText.slice(0, 200);
  current.label.textContent = text;
  current.label.style.display = text.length > 0 ? "block" : "none";
}

export function clearCursor(): void {
  if (state === undefined) return;
  try {
    if (typeof state.host.hidePopover === "function") state.host.hidePopover();
  } catch {
    // Not open.
  }
  state.host.remove();
  state = undefined;
}
