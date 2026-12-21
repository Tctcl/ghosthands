import { CAMERA_GUIDE_URL, type Availability } from "../../shared/camera.js";

export type { Availability };

export type CameraBackendKind = "mf" | "directshow" | "v4l2loopback" | "unsupported";
export type AudioBackendKind = "vb-cable" | "pipewire" | "unsupported";

export interface VideoFormat {
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  /** NV12 for the native Windows helper; h264 for the Linux ffmpeg v4l2loopback child. Defaults to nv12. */
  readonly pixelFormat?: "nv12" | "h264" | undefined;
  /** The device name other programs see, such as "Ghosthands Camera (Pixel 7 Pro)". */
  readonly name?: string | undefined;
}

export interface CameraFrame {
  readonly data: Uint8Array;
  readonly pts?: number;
  readonly format?: "nv12" | "h264";
  readonly width?: number;
  readonly height?: number;
}

export interface AudioFormat {
  readonly sampleRate: number;
  readonly channels: number;
  readonly encoding: "s16le";
  /** Buffer size in milliseconds: smaller is lower latency, larger drops out less. */
  readonly bufferMs?: number | undefined;
  /** The virtual microphone name other programs see, such as "Ghosthands Microphone (Pixel 7 Pro)". */
  readonly name?: string | undefined;
}

export interface AudioFrame {
  readonly data: Uint8Array;
  readonly pts?: number;
}

export interface VirtualCameraBackend {
  readonly kind?: string | undefined;
  /** Whether this backend can be used on this computer, with a reason when it can't. */
  available(): Promise<Availability>;
  start(format: VideoFormat): void | Promise<void>;
  pushFrame(frame: CameraFrame): void;
  stop(): void | Promise<void>;
}

export interface AudioSinkBackend {
  readonly kind?: string | undefined;
  available(): Promise<Availability>;
  start(format: AudioFormat): void | Promise<void>;
  pushFrame(frame: AudioFrame): void;
  stop(): void | Promise<void>;
}

/** Windows 11 starts at build 22000. `os.release()` on Windows looks like "10.0.22631". */
export function parseWindowsBuild(release: string): number | undefined {
  const match = /^\s*\d+\.\d+\.(\d+)/.exec(release);
  if (match?.[1] === undefined) return undefined;
  const build = Number.parseInt(match[1], 10);
  return Number.isInteger(build) && build > 0 ? build : undefined;
}

/** Picks the virtual camera implementation for the current OS and Windows build. */
export function selectCameraBackend(platform: string, osRelease: string): CameraBackendKind {
  if (platform === "win32") {
    const build = parseWindowsBuild(osRelease);
    return build !== undefined && build >= 22_000 ? "mf" : "directshow";
  }
  if (platform === "linux") return "v4l2loopback";
  return "unsupported";
}

export function selectAudioBackend(platform: string): AudioBackendKind {
  if (platform === "win32") return "vb-cable";
  if (platform === "linux") return "pipewire";
  return "unsupported";
}

function unavailable(kind: string, reason: string, guideUrl = CAMERA_GUIDE_URL): Availability {
  return { available: false, backend: kind, reason, guideUrl };
}

/** Windows camera output waits for the native Media Foundation or DirectShow helper. */
export class UnavailableCameraBackend implements VirtualCameraBackend {
  constructor(readonly kind: "mf" | "directshow" | "unsupported" = "unsupported") {}

  available(): Promise<Availability> {
    if (this.kind === "mf") {
      return Promise.resolve(
        unavailable(
          "mf",
          "The Windows virtual camera helper is not available on this computer. Reinstall Ghosthands, or build native/camera-helper.",
        ),
      );
    }
    if (this.kind === "directshow") {
      return Promise.resolve(
        unavailable(
          "directshow",
          "The Windows virtual camera helper is not available on this computer. Reinstall Ghosthands, or build native/camera-helper.",
        ),
      );
    }
    return Promise.resolve(unavailable("unsupported", "Virtual camera output is not supported on this system."));
  }

  async start(_format?: VideoFormat): Promise<void> {
    const state = await this.available();
    throw new Error(state.reason ?? "The virtual camera is not available.");
  }

  pushFrame(_frame?: CameraFrame): void {
    // Nothing to do until the helper exists.
  }

  stop(): void {
    // Nothing to stop.
  }
}

export class UnavailableAudioBackend implements AudioSinkBackend {
  constructor(readonly kind = "unsupported") {}

  available(): Promise<Availability> {
    return Promise.resolve(
      unavailable(
        this.kind,
        this.kind === "vb-cable"
          ? "VB-Cable was not found on this computer. Install VB-Cable from VB-Audio, then try again."
          : "The virtual microphone is not supported on this system.",
      ),
    );
  }

  async start(_format?: AudioFormat): Promise<void> {
    const state = await this.available();
    throw new Error(state.reason ?? "The virtual microphone is not available.");
  }

  pushFrame(_frame?: AudioFrame): void {
    // Nothing to do.
  }

  stop(): void {
    // Nothing to stop.
  }
}
