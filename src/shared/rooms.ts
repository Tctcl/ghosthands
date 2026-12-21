import { MAIN_DISPLAY } from "./screen.js";

/** One open room: a virtual display (or the main-screen fallback) with an app in it. */
export interface Room {
  /** Room id, also the display id to pass to action tools. */
  readonly id: string;
  readonly serial: string;
  /** Package name of the app opened into the room. */
  readonly app: string;
  /** Effective display: the room id for a virtual display, "main" on fallback. */
  readonly display: string;
  /** True when virtual displays aren't available and the app opened on the main screen instead. */
  readonly fallback: boolean;
  /** Plain explanation shown to the user and the agent when fallback happened. */
  readonly message?: string;
  readonly width?: number;
  readonly height?: number;
  readonly dpi?: number;
}

/** A room as the UI sees it, including a fallback room whose effective display is the main screen. */
export function roomEffectiveDisplay(room: Room): string {
  return room.fallback ? MAIN_DISPLAY : room.display;
}
