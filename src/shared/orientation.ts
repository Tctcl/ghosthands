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
 * Android `settings` shell arguments for an orientation. Auto turns rotation lock off;
 * the fixed orientations turn rotation lock on and set the four-way user_rotation value.
 */
export function orientationSettingsCommands(orientation: DeviceOrientation): readonly SettingsCommand[] {
  const rotation = userRotationFor(orientation);
  if (rotation === undefined) {
    return [["settings", "put", "system", "accelerometer_rotation", "1"]];
  }
  return [
    ["settings", "put", "system", "accelerometer_rotation", "0"],
    ["settings", "put", "system", "user_rotation", String(rotation)],
  ];
}
