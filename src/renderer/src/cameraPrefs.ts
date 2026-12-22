import type { CameraFacing } from "../../shared/camera.js";

export const CAMERA_PREFS_STORAGE_KEY = "ghosthands.cameraPrefs";

/** Which phone camera and whether the microphone is on when Camera mode starts. */
export interface CameraPrefs {
  readonly facing: CameraFacing;
  readonly mic: boolean;
}

export const DEFAULT_CAMERA_PREFS: CameraPrefs = { facing: "back", mic: false };

export interface CameraPrefsStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Tolerant parser: anything unknown falls back to the default. */
export function parseCameraPrefs(raw: string | null | undefined): CameraPrefs {
  if (raw === null || raw === undefined) return DEFAULT_CAMERA_PREFS;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return DEFAULT_CAMERA_PREFS;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return DEFAULT_CAMERA_PREFS;
  const record = value as Record<string, unknown>;
  return {
    facing: record["facing"] === "front" ? "front" : "back",
    mic: typeof record["mic"] === "boolean" ? record["mic"] : DEFAULT_CAMERA_PREFS.mic,
  };
}

export function loadCameraPrefs(storage: Pick<CameraPrefsStorage, "getItem">): CameraPrefs {
  try {
    return parseCameraPrefs(storage.getItem(CAMERA_PREFS_STORAGE_KEY));
  } catch {
    return DEFAULT_CAMERA_PREFS;
  }
}

export function saveCameraPrefs(storage: Pick<CameraPrefsStorage, "setItem">, prefs: CameraPrefs): void {
  try {
    storage.setItem(CAMERA_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Storage can be unavailable; the choice then lasts for this session only.
  }
}

/** The prefs saved in this window, or the defaults when storage cannot be read. */
export function currentCameraPrefs(): CameraPrefs {
  try {
    return loadCameraPrefs(window.localStorage);
  } catch {
    return DEFAULT_CAMERA_PREFS;
  }
}
