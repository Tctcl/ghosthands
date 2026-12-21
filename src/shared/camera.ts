/** Types shared by the camera and audio mode in main, preload and the window. */

export const CAMERA_GUIDE_URL = "https://tctcl.de/apps/ghosthands/docs/camera-and-audio/";

export type CameraFacing = "front" | "back";

/** A camera can be chosen by facing, or by a specific camera id reported by the phone. */
export type CameraSource =
  | { readonly kind: "facing"; readonly facing: CameraFacing }
  | { readonly kind: "id"; readonly id: string };

export interface CameraInfo {
  readonly id: string;
  readonly facing?: CameraFacing;
  readonly label: string;
}

export interface CameraResolution {
  readonly width: number;
  readonly height: number;
  readonly label: string;
}

export const CAMERA_RESOLUTIONS: readonly CameraResolution[] = [
  { width: 1920, height: 1080, label: "1920 x 1080" },
  { width: 1280, height: 720, label: "1280 x 720" },
  { width: 640, height: 480, label: "640 x 480" },
];

export const CAMERA_FPS = [15, 30, 60] as const;

export interface CameraSettings {
  readonly serial: string;
  readonly camera: CameraSource;
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly mic: boolean;
  readonly phoneSpeaker: boolean;
}

export const DEFAULT_CAMERA_SETTINGS = {
  camera: { kind: "facing", facing: "back" },
  width: 1280,
  height: 720,
  fps: 30,
  mic: false,
  phoneSpeaker: false,
} as const satisfies Omit<CameraSettings, "serial">;

/** scrcpy has one audio source per session. The microphone wins when both toggles are on. */
export function resolveAudioSource(settings: Pick<CameraSettings, "mic" | "phoneSpeaker">): "mic" | "output" | undefined {
  if (settings.mic) return "mic";
  if (settings.phoneSpeaker) return "output";
  return undefined;
}

/** How a backend reports that it can (or cannot) be used on this computer. */
export interface Availability {
  readonly available: boolean;
  /** Short backend id, such as "mf", "directshow", "v4l2loopback", "vb-cable" or "pipewire". */
  readonly backend: string;
  readonly reason?: string;
  readonly guideUrl?: string;
}

export interface CameraModeInfo {
  readonly virtualCamera: Availability;
  readonly virtualMic: Availability;
}

export type CameraStreamStatus = "starting" | "running" | "stopped" | "error";

/** What the window needs to show a live badge and remember the active camera session. */
export interface CameraModeState {
  readonly running: boolean;
  readonly serial?: string;
  readonly mic: boolean;
  readonly phoneSpeaker: boolean;
}

export type CameraEvent =
  | { readonly kind: "state"; readonly state: CameraModeState }
  | { readonly kind: "status"; readonly status: CameraStreamStatus; readonly message?: string }
  | { readonly kind: "config"; readonly codec: string; readonly width: number; readonly height: number }
  | { readonly kind: "frame"; readonly key: boolean; readonly pts: number; readonly data: Uint8Array };

export type CameraActionResult = { readonly ok: true } | { readonly ok: false; readonly error: string };

export type CameraListResult =
  | { readonly ok: true; readonly cameras: readonly CameraInfo[] }
  | { readonly ok: false; readonly error: string };
