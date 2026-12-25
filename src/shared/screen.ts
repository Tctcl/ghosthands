import type { PhysicalDisplay } from "./displays.js";
import type { MacroKey, MacroKeyModifiers, NormalizedPoint } from "./macros.js";

/** The display id of the device's own main screen. */
export const MAIN_DISPLAY = "main";

/** First-class screen id: one device serial and one Ghosthands display id. */
export interface ScreenId {
  readonly serial: string;
  readonly display: string;
}

export type ScreenKind = "main" | "physical" | "virtual" | "room";

/** One panel's screen: a physical display, a virtual display, or a room. */
export interface ScreenInfo {
  /** Stable id the canvas and API use for this screen. */
  readonly id: ScreenId;
  readonly serial: string;
  /** Display id to pass to screen and action calls: "main", "display-1", "virtual-1" or "room-1". */
  readonly display: string;
  readonly kind: ScreenKind;
  readonly label: string;
  readonly androidDisplayId?: number;
  readonly width?: number;
  readonly height?: number;
  readonly dpi?: number;
  readonly running?: boolean;
  readonly keepScreenOff?: boolean;
}

export function screenId(serial: string, display: string = MAIN_DISPLAY): ScreenId {
  return { serial, display };
}

/** Canonical string form of a screen id. Serial and display ids never contain "#". */
export function formatScreenId(id: ScreenId): string {
  return `${id.serial}#${id.display}`;
}

export function parseScreenId(raw: string): ScreenId | undefined {
  const at = raw.indexOf("#");
  if (at <= 0 || at === raw.length - 1) return undefined;
  const serial = raw.slice(0, at);
  const display = raw.slice(at + 1);
  if (serial === "" || display === "") return undefined;
  return { serial, display };
}

/** Stable key for one screen session: a device serial and a display id. */
export function screenKey(serial: string, display: string = MAIN_DISPLAY): string {
  return `${serial}\u0000${display}`;
}

export function screenDisplayKind(display: string = MAIN_DISPLAY): ScreenKind {
  if (display === MAIN_DISPLAY) return "main";
  if (/^display-\d+$/.test(display)) return "physical";
  if (/^virtual-\d+$/.test(display)) return "virtual";
  if (/^room-\d+$/.test(display)) return "room";
  return "physical";
}

/** Android display id for a physical screen id, or undefined for a virtual display. */
export function physicalDisplayIdFor(display: string): number | undefined {
  if (display === MAIN_DISPLAY) return 0;
  const match = /^display-(\d+)$/.exec(display);
  if (match?.[1] === undefined) return undefined;
  const id = Number.parseInt(match[1], 10);
  return Number.isInteger(id) && id > 0 ? id : undefined;
}

export function displayIdForPhysical(androidDisplayId: number): string {
  return androidDisplayId === 0 ? MAIN_DISPLAY : `display-${androidDisplayId}`;
}

/** Turns one physical display into a screen panel model. */
export function physicalDisplayToScreen(serial: string, display: PhysicalDisplay): ScreenInfo {
  const ghostDisplay = displayIdForPhysical(display.id);
  return {
    id: screenId(serial, ghostDisplay),
    serial,
    display: ghostDisplay,
    kind: display.id === 0 ? "main" : "physical",
    label: display.name.trim() === "" ? (display.id === 0 ? "Main screen" : `Display ${display.id}`) : display.name,
    androidDisplayId: display.id,
    ...(display.width === undefined ? {} : { width: display.width }),
    ...(display.height === undefined ? {} : { height: display.height }),
    ...(display.dpi === undefined ? {} : { dpi: display.dpi }),
  };
}

/**
 * Builds the canvas screen list for one device: the main screen, every physical display,
 * then any extra virtual or room screens. Later entries with the same display id win.
 */
export function buildScreenInfos(
  serial: string,
  displays: readonly PhysicalDisplay[],
  extras: readonly ScreenInfo[] = [],
): ScreenInfo[] {
  const byDisplay = new Map<string, ScreenInfo>();
  const main: ScreenInfo = {
    id: screenId(serial, MAIN_DISPLAY),
    serial,
    display: MAIN_DISPLAY,
    kind: "main",
    label: "Main screen",
    androidDisplayId: 0,
  };
  byDisplay.set(MAIN_DISPLAY, main);
  for (const display of displays) {
    const info = physicalDisplayToScreen(serial, display);
    byDisplay.set(info.display, info);
  }
  for (const extra of extras) {
    if (extra.serial !== serial) continue;
    const existing = byDisplay.get(extra.display);
    if (existing === undefined) {
      byDisplay.set(extra.display, extra);
      continue;
    }
    const width = extra.width ?? existing.width;
    const height = extra.height ?? existing.height;
    const dpi = extra.dpi ?? existing.dpi;
    const androidDisplayId = extra.androidDisplayId ?? existing.androidDisplayId;
    byDisplay.set(extra.display, {
      id: existing.id,
      serial,
      display: extra.display,
      kind: extra.kind,
      label: extra.label === "" ? existing.label : extra.label,
      ...(androidDisplayId === undefined ? {} : { androidDisplayId }),
      ...(width === undefined ? {} : { width }),
      ...(height === undefined ? {} : { height }),
      ...(dpi === undefined ? {} : { dpi }),
      ...(extra.running === undefined && existing.running === undefined
        ? {}
        : { running: extra.running ?? existing.running }),
      ...(extra.keepScreenOff === undefined && existing.keepScreenOff === undefined
        ? {}
        : { keepScreenOff: extra.keepScreenOff ?? existing.keepScreenOff }),
    });
  }
  return [...byDisplay.values()];
}

export type ScreenQuality = "full" | "grid";

/** Input the user sends to a device's screen. Positions are in video pixels. */
export type ScreenInput =
  | {
      readonly kind: "touch";
      readonly action: "down" | "move" | "up";
      readonly x: number;
      readonly y: number;
      /** scrcpy pointer id 0..9; omitted uses the generic finger. */
      readonly pointerId?: number | undefined;
    }
  | { readonly kind: "scroll"; readonly x: number; readonly y: number; readonly dx: number; readonly dy: number }
  | { readonly kind: "key"; readonly keycode: number; readonly ctrl: boolean }
  | { readonly kind: "text"; readonly text: string }
  /** A key sent through a scrcpy UHID keyboard, which works on the lock screen and with modifiers. */
  | {
      readonly kind: "hidKey";
      readonly key: MacroKey;
      readonly modifiers?: MacroKeyModifiers | undefined;
    }
  /** Plain ASCII text typed through a scrcpy UHID keyboard, such as a PIN on the lock screen. */
  | { readonly kind: "hidText"; readonly text: string }
  /** Paste sends the PC clipboard to the phone and pastes it; copy and cut bring the phone's selection to the PC. */
  | { readonly kind: "clipboard"; readonly action: "paste" | "copy" | "cut" };

/** One screen in the Grid whose input is broadcast to every selected screen. */
export interface BroadcastTarget {
  readonly serial: string;
  readonly display?: string;
}

/** User input sent to several selected screens. Touches use screen fractions from 0 to 1. */
export type BroadcastInput =
  | { readonly kind: "tap"; readonly point: NormalizedPoint }
  | {
      readonly kind: "swipe";
      readonly from: NormalizedPoint;
      readonly to: NormalizedPoint;
      readonly durationMs: number;
    }
  | {
      readonly kind: "scroll";
      readonly point: NormalizedPoint;
      readonly dx: number;
      readonly dy: number;
    }
  | { readonly kind: "key"; readonly keycode: number; readonly ctrl: boolean }
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "hidKey"; readonly key: MacroKey; readonly modifiers?: MacroKeyModifiers | undefined }
  | { readonly kind: "hidText"; readonly text: string };

export interface BroadcastTargetResult {
  readonly serial: string;
  readonly display: string;
  readonly ok: boolean;
  readonly error?: string;
}

export interface BroadcastOutcome {
  readonly results: readonly BroadcastTargetResult[];
}

/** What the main process tells the window about a device screen. */
export type ScreenEvent =
  | {
      readonly serial: string;
      /** "main" for the phone's own screen, or a room id for a virtual display. */
      readonly display: string;
      readonly kind: "status";
      readonly status: "starting" | "running" | "stopped" | "error";
      readonly message?: string;
    }
  | {
      readonly serial: string;
      readonly display: string;
      /** The phone's own screen went off or came back. While it is off, no pictures arrive. */
      readonly kind: "power";
      readonly on: boolean;
    }
  | {
      readonly serial: string;
      readonly display: string;
      readonly kind: "config";
      readonly codec: string;
      readonly width: number;
      readonly height: number;
    }
  | {
      readonly serial: string;
      readonly display: string;
      readonly kind: "frame";
      readonly key: boolean;
      readonly pts: number;
      readonly data: Uint8Array;
    };

/** Android key codes the UI sends. */
export const AndroidKey = {
  home: 3,
  /** KEYCODE_A; the letters follow in order up to KEYCODE_Z (54). */
  a: 29,
  back: 4,
  dpadUp: 19,
  dpadDown: 20,
  dpadLeft: 21,
  dpadRight: 22,
  tab: 61,
  space: 62,
  enter: 66,
  del: 67,
  pageUp: 92,
  pageDown: 93,
  escape: 111,
  forwardDel: 112,
  moveHome: 122,
  moveEnd: 123,
  appSwitch: 187,
  volumeUp: 24,
  volumeDown: 25,
  /** Turns the screen on and never off, unlike the power key. */
  wakeUp: 224,
} as const;

/** Clockwise rotation of the displayed video in degrees. */
export type QuarterTurn = 0 | 90 | 180 | 270;

export function isQuarterTurn(value: number): value is QuarterTurn {
  return value === 0 || value === 90 || value === 180 || value === 270;
}

/** A movement on the turned picture, as the same movement on the phone's own picture. */
export function toVideoVector(
  vector: { readonly x: number; readonly y: number },
  rotation: QuarterTurn,
): { readonly x: number; readonly y: number } {
  switch (rotation) {
    case 0:
      return vector;
    case 90:
      return { x: vector.y, y: 0 - vector.x };
    case 180:
      return { x: 0 - vector.x, y: 0 - vector.y };
    case 270:
      return { x: 0 - vector.y, y: vector.x };
  }
}

/** Where a point of the video (fractions, 0..1) shows on the turned picture. */
export function toViewNormalized(
  point: { readonly x: number; readonly y: number },
  rotation: QuarterTurn,
): { readonly x: number; readonly y: number } {
  switch (rotation) {
    case 0:
      return point;
    case 90:
      return { x: 1 - point.y, y: point.x };
    case 180:
      return { x: 1 - point.x, y: 1 - point.y };
    case 270:
      return { x: point.y, y: 1 - point.x };
  }
}

function clamp(value: number, max: number): number {
  return Math.min(Math.max(value, 0), max - 1);
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/**
 * Maps a pointer position on the displayed video to fractions of the video frame, clamped
 * to 0..1. `rect` is the displayed video's bounding box on screen. When the view is rotated
 * clockwise, the box is the rotated video's bounding box, so the coordinates are unrotated
 * back into the video frame before scaling.
 */
export function toVideoNormalized(
  clientX: number,
  clientY: number,
  rect: { readonly left: number; readonly top: number; readonly width: number; readonly height: number },
  rotation: QuarterTurn = 0,
): { readonly x: number; readonly y: number } {
  if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 };
  const sx = clamp01((clientX - rect.left) / rect.width);
  const sy = clamp01((clientY - rect.top) / rect.height);
  switch (rotation) {
    case 0:
      return { x: sx, y: sy };
    case 90:
      return { x: sy, y: 1 - sx };
    case 180:
      return { x: 1 - sx, y: 1 - sy };
    case 270:
      return { x: 1 - sy, y: sx };
  }
}

/**
 * Maps a pointer position on the displayed video to video pixels, clamped to the frame.
 * `rect` is the displayed video's box on screen; the video fills it at its aspect ratio
 * (scaled by the stage fit), optionally rotated clockwise.
 */
export function toVideoPosition(
  clientX: number,
  clientY: number,
  rect: { readonly left: number; readonly top: number; readonly width: number; readonly height: number },
  video: { readonly width: number; readonly height: number },
  rotation: QuarterTurn = 0,
): { x: number; y: number } {
  const point = toVideoNormalized(clientX, clientY, rect, rotation);
  return {
    x: clamp(Math.round(point.x * video.width), video.width),
    y: clamp(Math.round(point.y * video.height), video.height),
  };
}
