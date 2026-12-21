import type { Device } from "./devices.js";

/** Result of asking the main process for devices. adb problems come back as data, not as thrown errors. */
export type DeviceListResult =
  | { readonly ok: true; readonly devices: readonly Device[] }
  | { readonly ok: false; readonly error: string };

/** What the preload script exposes to the renderer as `window.ghosthands`. */
export interface GhosthandsApi {
  listDevices(): Promise<DeviceListResult>;
}

export const IPC = {
  listDevices: "devices:list",
} as const;
