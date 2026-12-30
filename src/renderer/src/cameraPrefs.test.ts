import { describe, expect, it } from "vitest";
import { DEFAULT_APP_SETTINGS } from "../../shared/settings.js";
import {
  CAMERA_PREFS_STORAGE_KEY,
  DEFAULT_CAMERA_PREFS,
  cameraLensKey,
  cameraSettingsFor,
  loadCameraPrefs,
  parseCameraPrefs,
  saveCameraPrefs,
  subscribeCameraPrefs,
  type CameraPrefs,
} from "./cameraPrefs";

const audio = DEFAULT_APP_SETTINGS.audio;

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

describe("camera prefs", () => {
  it("falls back to the defaults for missing or broken data", () => {
    for (const raw of [null, "{ broken", "[]", JSON.stringify({ facing: "front", mic: true })]) {
      expect(parseCameraPrefs(raw)).toEqual(DEFAULT_CAMERA_PREFS);
    }
  });

  it("saves and reloads the choices", () => {
    const storage = memoryStorage();
    const prefs: CameraPrefs = {
      width: 1920,
      height: 1080,
      fps: 60,
      sound: "mic",
      channels: 1,
      lenses: { [cameraLensKey("SERIAL1", "back")]: "2" },
    };
    saveCameraPrefs(storage, prefs);
    expect(loadCameraPrefs(storage)).toEqual(prefs);
  });

  it("ignores values it doesn't know", () => {
    const storage = memoryStorage({
      [CAMERA_PREFS_STORAGE_KEY]: JSON.stringify({ width: 9, height: 9, fps: 7, sound: "loud", channels: 5, lenses: { a: "x; rm" } }),
    });
    expect(loadCameraPrefs(storage)).toEqual(DEFAULT_CAMERA_PREFS);
  });
});

describe("camera settings", () => {
  it("uses the side the panel shows, without sound by default", () => {
    expect(cameraSettingsFor("SERIAL1", "front", DEFAULT_CAMERA_PREFS, audio)).toMatchObject({
      serial: "SERIAL1",
      camera: { kind: "facing", facing: "front" },
      mic: false,
      phoneSpeaker: false,
    });
  });

  it("uses a chosen lens only for its own phone and side", () => {
    const prefs = { ...DEFAULT_CAMERA_PREFS, lenses: { [cameraLensKey("SERIAL1", "back")]: "2" } };
    expect(cameraSettingsFor("SERIAL1", "back", prefs, audio).camera).toEqual({ kind: "id", id: "2", facing: "back" });
    expect(cameraSettingsFor("SERIAL1", "front", prefs, audio).camera).toEqual({ kind: "facing", facing: "front" });
    expect(cameraSettingsFor("SERIAL2", "back", prefs, audio).camera).toEqual({ kind: "facing", facing: "back" });
  });

  it("follows the audio settings until a sound is picked", () => {
    const forwarding = { ...audio, forwarding: true };
    expect(cameraSettingsFor("SERIAL1", "back", DEFAULT_CAMERA_PREFS, forwarding).phoneSpeaker).toBe(true);
    const mic = cameraSettingsFor("SERIAL1", "back", { ...DEFAULT_CAMERA_PREFS, sound: "mic" }, forwarding);
    expect(mic).toMatchObject({ mic: true, phoneSpeaker: false });
  });

  it("always asks for the pro camera with the chosen size, frame rate and a valid lens id", () => {
    const prefs = {
      ...DEFAULT_CAMERA_PREFS,
      width: 1920,
      height: 1080,
      fps: 60,
      lenses: { [cameraLensKey("SERIAL1", "back")]: "0:5" },
    };
    expect(cameraSettingsFor("SERIAL1", "back", prefs, audio).pro).toEqual({
      width: 1920,
      height: 1080,
      fps: 60,
      lens: "0:5",
    });
    expect(cameraSettingsFor("SERIAL2", "back", prefs, audio).pro).toEqual({ width: 1920, height: 1080, fps: 60 });
    const invalid = { ...DEFAULT_CAMERA_PREFS, lenses: { [cameraLensKey("SERIAL1", "back")]: "x; rm" } };
    expect(cameraSettingsFor("SERIAL1", "back", invalid, audio)).toMatchObject({
      camera: { kind: "facing", facing: "back" },
      pro: { width: 1280, height: 720, fps: 30 },
    });
  });

  it("keeps a lens id with a physical lens and ignores lens ids that aren't valid", () => {
    const storage = memoryStorage({
      [CAMERA_PREFS_STORAGE_KEY]: JSON.stringify({
        width: 1920,
        height: 1080,
        fps: 60,
        lenses: { good: "0:5", bad: "0:5; rm" },
      }),
    });
    expect(loadCameraPrefs(storage).lenses).toEqual({ good: "0:5" });
  });

  it("tells open camera pages when a recording changes the camera size or frame rate", () => {
    const storage = memoryStorage();
    const seen: CameraPrefs[] = [];
    const unsubscribe = subscribeCameraPrefs((prefs) => seen.push(prefs));
    try {
      const next = { ...DEFAULT_CAMERA_PREFS, width: 1920, height: 1080, fps: 60 };
      saveCameraPrefs(storage, next);
      expect(seen).toEqual([next]);
    } finally {
      unsubscribe();
    }
    saveCameraPrefs(storage, { ...DEFAULT_CAMERA_PREFS, fps: 15 });
    expect(seen).toHaveLength(1);
  });
});
