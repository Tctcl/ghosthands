/** Types shared by the camera and audio mode in main, preload and the window. */

import type { Lens, Measured, PictureTurn, PhotoTaken, ProChange, ProSettings } from "./pro-camera.js";

export type { PictureTurn } from "./pro-camera.js";

export const CAMERA_GUIDE_URL = "https://tctcl.de/apps/ghosthands/docs/camera-and-audio/";

export type CameraFacing = "front" | "back";

/** A camera can be chosen by facing, or by a specific camera id reported by the phone. */
export type CameraSource =
  | { readonly kind: "facing"; readonly facing: CameraFacing }
  | { readonly kind: "id"; readonly id: string; /** The side this lens is on, when known. */ readonly facing?: CameraFacing | undefined };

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

export type AudioChannels = 1 | 2;

export const AUDIO_SAMPLE_RATES = [48_000, 44_100, 32_000, 16_000] as const;
export type AudioSampleRate = (typeof AUDIO_SAMPLE_RATES)[number];

export interface AudioOption<Value extends number = number> {
  readonly value: Value;
  readonly label: string;
  /** Plain explanation shown under the field. */
  readonly note: string;
}

export const AUDIO_SAMPLE_RATE_OPTIONS: readonly AudioOption<AudioSampleRate>[] = [
  { value: 48_000, label: "48 kHz", note: "Default. The phone sends 48 kHz audio, so nothing is converted." },
  { value: 44_100, label: "44.1 kHz", note: "Common for music apps. Converted from the phone's 48 kHz audio." },
  { value: 32_000, label: "32 kHz", note: "Wideband speech. Smaller, converted from the phone's 48 kHz audio." },
  { value: 16_000, label: "16 kHz", note: "Narrowband speech. Smallest, converted from the phone's 48 kHz audio." },
];

export const AUDIO_CHANNEL_OPTIONS: readonly AudioOption<AudioChannels>[] = [
  { value: 1, label: "Mono", note: "One channel. Smaller and enough for voice calls." },
  { value: 2, label: "Stereo", note: "Default. Keeps the left and right channels separate." },
];

export const AUDIO_BUFFER_SIZES = [40, 80, 160] as const;
export type AudioBufferSize = (typeof AUDIO_BUFFER_SIZES)[number];

export const AUDIO_BUFFER_OPTIONS: readonly AudioOption<AudioBufferSize>[] = [
  { value: 40, label: "Small (40 ms)", note: "Lowest delay. Audio may drop out on a busy PC." },
  { value: 80, label: "Balanced (80 ms)", note: "Default. A short delay with room for small hiccups." },
  { value: 160, label: "Large (160 ms)", note: "Most delay. Fewer dropouts on a slow or busy PC." },
];

export const DEFAULT_AUDIO_SAMPLE_RATE: AudioSampleRate = 48_000;
export const DEFAULT_AUDIO_CHANNELS: AudioChannels = 2;
export const DEFAULT_AUDIO_BUFFER_MS: AudioBufferSize = 80;

export interface CameraSettings {
  readonly serial: string;
  /** True for audio-only mode: the phone is used as a microphone or audio source without a camera. */
  readonly audioOnly: boolean;
  readonly camera: CameraSource;
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly mic: boolean;
  readonly phoneSpeaker: boolean;
  /** Copies the phone's sound while it keeps playing there. Apps can refuse that: then the copy is silent. */
  readonly copySound?: boolean;
  readonly audioSampleRate: AudioSampleRate;
  readonly audioChannels: AudioChannels;
  readonly audioBufferMs: AudioBufferSize;
  /** Pro camera settings to change when the phone supports lenses and manual settings. */
  readonly pro?: ProChange | undefined;
}

export const DEFAULT_CAMERA_SETTINGS = {
  audioOnly: false,
  camera: { kind: "facing", facing: "back" },
  width: 1280,
  height: 720,
  fps: 30,
  mic: false,
  phoneSpeaker: false,
  audioSampleRate: DEFAULT_AUDIO_SAMPLE_RATE,
  audioChannels: DEFAULT_AUDIO_CHANNELS,
  audioBufferMs: DEFAULT_AUDIO_BUFFER_MS,
} as const satisfies Omit<CameraSettings, "serial">;

export const DEFAULT_CAMERA_BASE_NAME = "Ghosthands Camera";
export const DEFAULT_MIC_BASE_NAME = "Ghosthands Microphone";

/** Keeps a phone model safe for device names and copyable shell commands. */
export function sanitizeDeviceName(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  const cleaned = raw
    .replace(/[^A-Za-z0-9 ._()+-]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 48)
    .trim();
  return cleaned === "" ? undefined : cleaned;
}

/** The virtual camera name other programs see, such as "Ghosthands Camera (Pixel 7 Pro)". */
export function cameraNameFor(deviceName: string | undefined, baseName = DEFAULT_CAMERA_BASE_NAME): string {
  const base = baseName.trim() === "" ? DEFAULT_CAMERA_BASE_NAME : baseName.trim();
  const name = sanitizeDeviceName(deviceName);
  return name === undefined ? base : `${base} (${name})`;
}

/** The virtual microphone name other programs see, such as "Ghosthands Microphone (Pixel 7 Pro)". */
export function micNameFor(deviceName: string | undefined, baseName = DEFAULT_MIC_BASE_NAME): string {
  const base = baseName.trim() === "" ? DEFAULT_MIC_BASE_NAME : baseName.trim();
  const name = sanitizeDeviceName(deviceName);
  return name === undefined ? base : `${base} (${name})`;
}

export interface SetupCommand {
  readonly label: string;
  readonly command: string;
}

export interface SetupStep {
  readonly title: string;
  readonly detail: string;
  readonly commands?: readonly SetupCommand[];
  readonly link?: { readonly label: string; readonly url: string };
}

export interface DriverSetupGuide {
  readonly platform: "windows" | "linux" | "other";
  readonly steps: readonly SetupStep[];
}

/**
 * The driver checklist shown in Camera mode. Commands are shown as copyable text and
 * are never run by Ghosthands.
 */
export function buildDriverSetupGuide(platform: string | undefined, deviceName: string | undefined): DriverSetupGuide {
  if (platform === "win32") {
    const cameraName = cameraNameFor(deviceName);
    return {
      platform: "windows",
      steps: [
        {
          title: "Install VB-Cable",
          detail:
            "VB-Cable is free donationware from VB-Audio. Its licence does not allow apps to bundle it, so install it yourself, then restart Windows. Other programs pick CABLE Output as the microphone; the device name itself is fixed.",
          link: { label: "VB-Audio VB-Cable", url: "https://vb-audio.com/Cable/" },
        },
        {
          title: "Add the virtual camera",
          detail:
            "Choose Add virtual camera, or tick it in the installer. It is added for your Windows account only and needs no administrator rights. Other programs list it as Ghosthands Camera. To give it another name, run this in the camera-helper folder of Ghosthands.",
          commands: [
            {
              label: "Command prompt",
              command: `ghosthands-camera-helper register --name "${cameraName}"`,
            },
          ],
        },
      ],
    };
  }
  if (platform === "linux") {
    const cardLabel = cameraNameFor(deviceName);
    const micName = micNameFor(deviceName);
    return {
      platform: "linux",
      steps: [
        {
          title: "Install v4l2loopback, ffmpeg and PipeWire tools",
          detail:
            "Pick the command for your distribution. Fedora keeps v4l2loopback and ffmpeg in RPM Fusion, so enable RPM Fusion first. Ghosthands never runs these commands for you.",
          commands: [
            {
              label: "Debian / Ubuntu (apt)",
              command: "sudo apt install v4l2loopback-dkms ffmpeg pipewire-bin pulseaudio-utils",
            },
            {
              label: "Fedora: enable RPM Fusion",
              command:
                "sudo dnf install https://mirrors.rpmfusion.org/free/fedora/rpmfusion-free-release-$(rpm -E %fedora).noarch.rpm",
            },
            {
              label: "Fedora (dnf)",
              command:
                "sudo dnf install akmod-v4l2loopback kernel-devel ffmpeg pipewire-utils pulseaudio-utils",
            },
            {
              label: "Arch Linux (pacman)",
              command:
                "sudo pacman -S v4l2loopback-dkms linux-headers ffmpeg pipewire pipewire-pulse libpulse",
            },
          ],
        },
        {
          title: "Load the virtual camera with the phone's label",
          detail:
            `Other programs see "${cardLabel}" and the microphone "${micName}". If you change the selected phone, reload the module with the new card_label.`,
          commands: [
            {
              label: "Load now",
              command: `sudo modprobe v4l2loopback video_nr=10 card_label="${cardLabel}" exclusive_caps=1`,
            },
            {
              label: "Keep the module after a reboot",
              command: `echo 'options v4l2loopback video_nr=10 card_label="${cardLabel}" exclusive_caps=1' | sudo tee /etc/modprobe.d/ghosthands-v4l2loopback.conf`,
            },
            {
              label: "Load the module at boot",
              command: "echo v4l2loopback | sudo tee /etc/modules-load.d/ghosthands-v4l2loopback.conf",
            },
          ],
        },
      ],
    };
  }
  return { platform: "other", steps: [] };
}

/** What scrcpy records: the microphone, or the phone's sound moved to the PC (output) or copied (playback). */
export type AudioSource = "mic" | "output" | "playback";

/** scrcpy has one audio source per session. The microphone wins when both toggles are on. */
export function resolveAudioSource(settings: Pick<CameraSettings, "mic" | "phoneSpeaker" | "copySound">): AudioSource | undefined {
  if (settings.mic) return "mic";
  if (settings.phoneSpeaker) return settings.copySound === true ? "playback" : "output";
  return undefined;
}

/** How a backend reports that it can (or cannot) be used on this computer. */
export interface Availability {
  readonly available: boolean;
  /** Short backend id, such as "directshow", "v4l2loopback", "vb-cable" or "pipewire". */
  readonly backend: string;
  readonly reason?: string;
  readonly guideUrl?: string;
}

export interface CameraModeInfo {
  readonly virtualCamera: Availability;
  readonly virtualMic: Availability;
  /** The host platform, so the window can show the right driver checklist. */
  readonly platform?: string | undefined;
}

export type CameraStreamStatus = "starting" | "running" | "stopped" | "error";

/** Lenses and manual settings of a running pro camera. */
export interface CameraProState {
  readonly lenses: readonly Lens[];
  readonly settings: ProSettings;
  readonly measured?: Measured | undefined;
}

/** What the window needs to show a live badge and remember the active camera session. */
export interface CameraModeState {
  readonly running: boolean;
  readonly serial?: string;
  readonly mic: boolean;
  readonly phoneSpeaker: boolean;
  readonly audioOnly?: boolean;
  /** The user or agent that started the session, shown on the live badge. */
  readonly startedBy?: string;
  readonly cameraFacing?: CameraFacing;
  /** The phone model used to name the virtual camera and microphone. */
  readonly deviceName?: string;
  /** True when other programs see this phone as the virtual camera. Only one phone can be. */
  readonly webcam?: boolean;
  /** Lenses and settings of the pro camera, or false when it fell back to the plain camera. */
  readonly pro?: CameraProState | false | undefined;
  /** Present while the camera's video is saved to a file. `since` is the time in milliseconds when that began. */
  readonly recording?: { readonly since: number } | undefined;
  /** How far the live video has to be turned clockwise to stand upright. */
  readonly turn?: PictureTurn | undefined;
  /** Why the last recording stopped by itself, such as a full disk. Kept until the next recording starts. */
  readonly recordError?: string | undefined;
}

/** What one phone's camera session reports. */
export type CameraModeEvent =
  | { readonly kind: "state"; readonly state: CameraModeState }
  | { readonly kind: "status"; readonly status: CameraStreamStatus; readonly message?: string }
  | { readonly kind: "config"; readonly codec: string; readonly width: number; readonly height: number }
  | { readonly kind: "frame"; readonly key: boolean; readonly pts: number; readonly data: Uint8Array }
  | { readonly kind: "measured"; readonly measured: Measured }
  | { readonly kind: "turn"; readonly turn: PictureTurn };

export type CameraEvent = CameraModeEvent & { readonly serial: string };

export type CameraActionResult = { readonly ok: true } | { readonly ok: false; readonly error: string };

export type CameraListResult =
  | { readonly ok: true; readonly cameras: readonly CameraInfo[] }
  | { readonly ok: false; readonly error: string };

export type CameraLensesResult =
  | { readonly ok: true; readonly lenses: readonly Lens[] }
  | { readonly ok: false; readonly error: string };

export type CameraChangeResult =
  | { readonly ok: true; readonly settings: ProSettings; readonly measured?: Measured | undefined }
  | { readonly ok: false; readonly error: string };

export interface CameraPhotoPreview {
  readonly jpeg: Uint8Array;
  readonly width: number;
  readonly height: number;
}

export interface CameraPhotoOutcome {
  readonly files: readonly string[];
  readonly taken: readonly PhotoTaken[];
  readonly settings: ProSettings;
  readonly preview?: CameraPhotoPreview | undefined;
}

export type CameraPhotoResult =
  | {
      readonly ok: true;
      readonly files: readonly string[];
      readonly taken: readonly PhotoTaken[];
      readonly settings: ProSettings;
      /** Small preview as a data URL. */
      readonly preview?: string | undefined;
    }
  | { readonly ok: false; readonly error: string };

export type CameraRecordStartResult =
  | { readonly ok: true; readonly folder?: string | undefined }
  | { readonly ok: false; readonly error: string };

export type CameraRecordStopResult =
  | { readonly ok: true; readonly files: readonly string[] }
  | { readonly ok: false; readonly error: string };
