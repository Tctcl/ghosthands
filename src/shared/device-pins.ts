import { z } from "zod";
import type { Device } from "./devices.js";

/** A device lock screen PIN: 4 to 12 digits. Never sent by agents or returned over IPC/MCP/API. */
export const PIN_MIN_LENGTH = 4;
export const PIN_MAX_LENGTH = 12;

export const pinSchema = z
  .string()
  .min(PIN_MIN_LENGTH, "a PIN of 4 to 12 digits")
  .max(PIN_MAX_LENGTH, "a PIN of 4 to 12 digits")
  .regex(/^\d+$/, "a PIN of 4 to 12 digits");

export type DevicePin = z.infer<typeof pinSchema>;

/** Result of unlocking a device with its saved PIN. The PIN is never part of it. */
export interface UnlockOutcome {
  readonly device: Device;
  readonly unlocked: boolean;
  readonly message: string;
}

export interface SavedPinStatus {
  /** Serials of devices that have a saved PIN. The PIN values themselves are never returned. */
  readonly serials: readonly string[];
}
