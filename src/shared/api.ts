import type { Device } from "./devices.js";
import type { ScreenEvent, ScreenInput } from "./screen.js";

/** Result of asking the main process for devices. adb problems come back as data, not as thrown errors. */
export type DeviceListResult =
  | { readonly ok: true; readonly devices: readonly Device[] }
  | { readonly ok: false; readonly error: string };

/** What the preload script exposes to the renderer as `window.ghosthands`. */
export interface GhosthandsApi {
  listDevices(): Promise<DeviceListResult>;
  /** Starts streaming a device's main screen. Progress and video arrive as screen events. */
  startScreen(serial: string): Promise<void>;
  stopScreen(serial: string): Promise<void>;
  sendInput(serial: string, input: ScreenInput): void;
  /** Subscribes to screen events of every device; returns the unsubscribe function. */
  onScreenEvent(listener: (event: ScreenEvent) => void): () => void;
}

export const IPC = {
  listDevices: "devices:list",
  startScreen: "screen:start",
  stopScreen: "screen:stop",
  screenInput: "screen:input",
  screenEvent: "screen:event",
} as const;
