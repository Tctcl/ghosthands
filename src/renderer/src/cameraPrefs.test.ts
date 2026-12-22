import { describe, expect, it } from "vitest";
import {
  CAMERA_PREFS_STORAGE_KEY,
  DEFAULT_CAMERA_PREFS,
  loadCameraPrefs,
  parseCameraPrefs,
  saveCameraPrefs,
} from "./cameraPrefs";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

describe("camera prefs", () => {
  it("uses the back camera with the mic off by default", () => {
    expect(parseCameraPrefs(null)).toEqual(DEFAULT_CAMERA_PREFS);
    expect(parseCameraPrefs("{ broken")).toEqual(DEFAULT_CAMERA_PREFS);
    expect(parseCameraPrefs("[]")).toEqual(DEFAULT_CAMERA_PREFS);
  });

  it("saves and reloads the choice", () => {
    const storage = memoryStorage();
    saveCameraPrefs(storage, { facing: "front", mic: false });
    expect(loadCameraPrefs(storage)).toEqual({ facing: "front", mic: false });
  });

  it("ignores unknown values", () => {
    const storage = memoryStorage({ [CAMERA_PREFS_STORAGE_KEY]: JSON.stringify({ facing: "up", mic: "yes" }) });
    expect(loadCameraPrefs(storage)).toEqual(DEFAULT_CAMERA_PREFS);
  });
});
