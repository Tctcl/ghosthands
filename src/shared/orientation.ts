import { z } from "zod";

/** Device orientation choices, using Android's accelerometer_rotation and user_rotation settings. */
export const DEVICE_ORIENTATIONS = [
  "auto",
  "portrait",
  "landscape",
  "portrait_reverse",
  "landscape_reverse",
] as const;

export type DeviceOrientation = (typeof DEVICE_ORIENTATIONS)[number];

export const DEFAULT_DEVICE_ORIENTATION: DeviceOrientation = "auto";

export const deviceOrientationSchema = z.enum(DEVICE_ORIENTATIONS);

export const ORIENTATION_LABELS: Readonly<Record<DeviceOrientation, string>> = {
  auto: "Auto",
  portrait: "Portrait",
  landscape: "Landscape",
  portrait_reverse: "Reverse portrait",
  landscape_reverse: "Reverse landscape",
};

/** The main orientation choices, with the reverse variants kept in the menu's second group. */
export const PRIMARY_ORIENTATIONS: readonly DeviceOrientation[] = ["auto", "portrait", "landscape"];
export const REVERSE_ORIENTATIONS: readonly DeviceOrientation[] = ["portrait_reverse", "landscape_reverse"];

export function orientationLabel(orientation: DeviceOrientation): string {
  return ORIENTATION_LABELS[orientation];
}

/** Android's Settings.System.USER_ROTATION value: 0, 1, 2 or 3; undefined for Auto. */
export function userRotationFor(orientation: DeviceOrientation): 0 | 1 | 2 | 3 | undefined {
  switch (orientation) {
    case "auto":
      return undefined;
    case "portrait":
      return 0;
    case "landscape":
      return 1;
    case "portrait_reverse":
      return 2;
    case "landscape_reverse":
      return 3;
  }
}

export type SettingsCommand = readonly string[];

/**
 * The phone shell commands for an orientation. Auto turns rotation lock off; the others turn it on
 * and set the rotation. Home screens and some apps ask to stay upright, so any turned orientation
 * also tells the phone's main display to ignore those requests. Android 11 and older lack that
 * command, so callers treat it as optional.
 */
export function orientationSettingsCommands(orientation: DeviceOrientation): {
  readonly settings: readonly SettingsCommand[];
  readonly ignoreAppRequests: SettingsCommand;
} {
  const rotation = userRotationFor(orientation);
  const lock = ["settings", "put", "system", "accelerometer_rotation", rotation === undefined ? "1" : "0"];
  return {
    settings: rotation === undefined ? [lock] : [lock, ["settings", "put", "system", "user_rotation", String(rotation)]],
    ignoreAppRequests: ["cmd", "window", "set-ignore-orientation-request", rotation === undefined || rotation === 0 ? "reset" : "true"],
  };
}

/** Reads accelerometer_rotation and user_rotation, one per line, back into an orientation. */
export function parseOrientationSettings(output: string): DeviceOrientation {
  const [sensors, rotation] = output.trim().split(/\r?\n/).map((line) => line.trim());
  if (sensors !== "0") return "auto";
  return DEVICE_ORIENTATIONS.find((orientation) => String(userRotationFor(orientation)) === rotation) ?? "auto";
}
