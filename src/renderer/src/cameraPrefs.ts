import {
  CAMERA_FPS,
  CAMERA_RESOLUTIONS,
  DEFAULT_CAMERA_SETTINGS,
  type AudioChannels,
  type CameraFacing,
  type CameraSettings,
} from "../../shared/camera.js";
import { lensIdSchema } from "../../shared/pro-camera.js";
import type { AppSettings } from "../../shared/settings.js";

export const CAMERA_PREFS_STORAGE_KEY = "ghosthands.cameraPrefs";

export const CAMERA_SOUNDS = [
  { value: "none", label: "No sound" },
  { value: "mic", label: "Phone mic" },
  { value: "output", label: "Phone audio" },
] as const;
export type CameraSound = (typeof CAMERA_SOUNDS)[number]["value"];

/** How phone cameras start on this PC. */
export interface CameraPrefs {
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  /** Undefined until the user picks one; the audio settings decide until then. */
  readonly sound?: CameraSound;
  readonly channels: AudioChannels;
  /** The chosen lens of a phone's side, by `cameraLensKey`. Sides without one use the phone's default. */
  readonly lenses: Readonly<Record<string, string>>;
}

export const DEFAULT_CAMERA_PREFS: CameraPrefs = {
  width: DEFAULT_CAMERA_SETTINGS.width,
  height: DEFAULT_CAMERA_SETTINGS.height,
  fps: DEFAULT_CAMERA_SETTINGS.fps,
  channels: DEFAULT_CAMERA_SETTINGS.audioChannels,
  lenses: {},
};

/** Sizes a pro camera can pick from the phone's video list. */
const PREF_RESOLUTIONS = [
  ...CAMERA_RESOLUTIONS,
  { width: 3840, height: 2160, label: "3840 x 2160" },
  { width: 2560, height: 1440, label: "2560 x 1440" },
  { width: 1080, height: 1080, label: "1080 x 1080" },
] as const;

/** Frame rates the pro camera controls offer. */
const PREF_FPS = [...new Set<number>([...CAMERA_FPS, 24, 25, 48, 90, 120, 240])];

const prefListeners = new Set<(prefs: CameraPrefs) => void>();

export function cameraLensKey(serial: string, facing: CameraFacing): string {
  return `${serial}#${facing}`;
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
  const resolution = PREF_RESOLUTIONS.find(
    (option) => option.width === record["width"] && option.height === record["height"],
  );
  const sound = CAMERA_SOUNDS.find((option) => option.value === record["sound"])?.value;
  const lenses = record["lenses"];
  return {
    width: resolution?.width ?? DEFAULT_CAMERA_PREFS.width,
    height: resolution?.height ?? DEFAULT_CAMERA_PREFS.height,
    fps: PREF_FPS.find((option) => option === record["fps"]) ?? DEFAULT_CAMERA_PREFS.fps,
    ...(sound === undefined ? {} : { sound }),
    channels: record["channels"] === 1 ? 1 : DEFAULT_CAMERA_PREFS.channels,
    lenses:
      typeof lenses !== "object" || lenses === null
        ? {}
        : Object.fromEntries(
            Object.entries(lenses).filter(
              (entry): entry is [string, string] =>
                typeof entry[1] === "string" && lensIdSchema.safeParse(entry[1]).success,
            ),
          ),
  };
}

export function loadCameraPrefs(storage: Pick<Storage, "getItem"> | undefined): CameraPrefs {
  try {
    return parseCameraPrefs(storage?.getItem(CAMERA_PREFS_STORAGE_KEY));
  } catch {
    return DEFAULT_CAMERA_PREFS;
  }
}

export function saveCameraPrefs(storage: Pick<Storage, "setItem"> | undefined, prefs: CameraPrefs): void {
  try {
    storage?.setItem(CAMERA_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Storage can be unavailable; the camera still starts with the defaults.
  }
  for (const listener of prefListeners) listener(prefs);
}

/** Tells the window when size, frame rate or another camera choice changes. */
export function subscribeCameraPrefs(listener: (prefs: CameraPrefs) => void): () => void {
  prefListeners.add(listener);
  return () => {
    prefListeners.delete(listener);
  };
}

/** The sound a camera starts with: the user's pick, or the audio settings' default. */
export function cameraSound(prefs: CameraPrefs, audio: AppSettings["audio"]): CameraSound {
  return prefs.sound ?? (audio.forwarding ? "output" : "none");
}

/** Everything a camera needs to start, from the user's camera choices and the audio settings. */
export function cameraSettingsFor(
  serial: string,
  facing: CameraFacing,
  prefs: CameraPrefs,
  audio: AppSettings["audio"],
): CameraSettings {
  const saved = prefs.lenses[cameraLensKey(serial, facing)];
  const lens = saved !== undefined && lensIdSchema.safeParse(saved).success ? saved : undefined;
  const sound = cameraSound(prefs, audio);
  return {
    serial,
    audioOnly: false,
    camera: lens === undefined ? { kind: "facing", facing } : { kind: "id", id: lens, facing },
    width: prefs.width,
    height: prefs.height,
    fps: prefs.fps,
    mic: sound === "mic",
    phoneSpeaker: sound === "output",
    audioSampleRate: audio.sampleRate,
    audioChannels: prefs.channels,
    audioBufferMs: audio.bufferMs,
    pro: {
      width: prefs.width,
      height: prefs.height,
      fps: prefs.fps,
      ...(lens === undefined ? {} : { lens }),
    },
  };
}
