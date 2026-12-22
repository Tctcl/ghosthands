import type { MacroKey, MacroKeyModifiers, NormalizedPoint } from "./macros.js";

/** The display id of the device's own main screen. */
export const MAIN_DISPLAY = "main";

export type ScreenQuality = "full" | "grid";

/** Stable key for one screen session: a device serial and a display id. */
export function screenKey(serial: string, display: string = MAIN_DISPLAY): string {
  return `${serial}\u0000${display}`;
}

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
  enter: 66,
  del: 67,
  pageUp: 92,
  pageDown: 93,
  escape: 111,
  forwardDel: 112,
  moveHome: 122,
  moveEnd: 123,
  appSwitch: 187,
} as const;

/** Clockwise rotation of the displayed video in degrees. */
export type QuarterTurn = 0 | 90 | 180 | 270;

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
