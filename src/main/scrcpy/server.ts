import type { AudioSource } from "../../shared/camera.js";
import { randomInt } from "node:crypto";

/** Where the server jar is pushed on the device. */
export const DEVICE_SERVER_PATH = "/data/local/tmp/ghosthands-scrcpy-server.jar";

import type { VideoCodec } from "../../shared/settings.js";

export interface VideoOptions {
  /** Longest side of the video in pixels; 0 keeps the device's size. */
  readonly maxSize: number;
  readonly maxFps: number;
  readonly bitRate: number;
  /** Video codec requested from scrcpy-server. H.264 is the only codec Ghosthands decodes. */
  readonly codec?: VideoCodec;
}

/** Grid tiles ask for a lower video load: smaller video and fewer frames per second. */

export const DEFAULT_VIDEO_OPTIONS: VideoOptions = { maxSize: 1920, maxFps: 60, bitRate: 8_000_000 };

/** Lower load for grid tiles: a smaller video and fewer frames per second. */
export const GRID_VIDEO_OPTIONS: VideoOptions = { maxSize: 720, maxFps: 10, bitRate: 2_000_000 };

/** Size and density of a scrcpy virtual display. */
export interface NewDisplayOptions {
  readonly width: number;
  readonly height: number;
  readonly dpi: number;
}

export interface ServerDisplayOptions {
  readonly newDisplay?: NewDisplayOptions;
  /**
   * An app is opened on the new display. scrcpy 5.1 then has to leave out the system's own bars,
   * because some Android 17 phones refuse to open an app on a display that has them
   * (Genymobile/scrcpy#7208).
   */
  readonly opensApp?: boolean;
  /** Keeps the phone's own screen off while the session runs (power_off_on_close plus screen power off). */
  readonly keepScreenOff?: boolean;
  /** Physical Android display id to mirror (main is 0; omitted keeps scrcpy's default display). */
  readonly displayId?: number;
}

/** A random session id: 31 bits, as scrcpy uses. */
export function randomScid(): number {
  return randomInt(0, 0x7fffffff);
}

export function socketName(scid: number): string {
  return `scrcpy_${scid.toString(16).padStart(8, "0")}`;
}

/** Formats `new_display=WIDTHxHEIGHT/DPI`, the scrcpy 5.x server option for a virtual display. */
export function formatNewDisplay(display: NewDisplayOptions): string {
  return `${display.width}x${display.height}/${display.dpi}`;
}

/** Arguments after `adb -s <serial> shell` that start the server for one screen session. */
export function serverShellArgs(
  version: string,
  scid: number,
  video: VideoOptions,
  display: ServerDisplayOptions | NewDisplayOptions = {},
): string[] {
  const newDisplay = "width" in display ? display : display.newDisplay;
  const keepScreenOff = "width" in display ? false : display.keepScreenOff === true;
  const opensApp = "width" in display ? false : display.opensApp === true;
  const displayId = "width" in display ? undefined : display.displayId;
  return [
    `CLASSPATH=${DEVICE_SERVER_PATH}`,
    "app_process",
    "/",
    "com.genymobile.scrcpy.Server",
    version,
    `scid=${scid.toString(16).padStart(8, "0")}`,
    "log_level=info",
    "tunnel_forward=true",
    "audio=false",
    "control=true",
    "clipboard_autosync=false",
    ...(newDisplay === undefined ? [] : [`new_display=${formatNewDisplay(newDisplay)}`]),
    ...(newDisplay !== undefined && opensApp ? ["vd_system_decorations=false"] : []),
    ...(newDisplay === undefined && displayId !== undefined && displayId > 0 ? [`display_id=${displayId}`] : []),
    ...(keepScreenOff ? ["power_off_on_close=true"] : []),
    `max_size=${video.maxSize}`,
    `max_fps=${video.maxFps}`,
    `video_bit_rate=${video.bitRate}`,
    `video_codec=${video.codec ?? "h264"}`,
  ];
}

/** Arguments after `adb -s <serial> shell` that print the names of the phone's apps. No screen, sound or control. */
export function appListShellArgs(version: string): string[] {
  return [`CLASSPATH=${DEVICE_SERVER_PATH}`, "app_process", "/", "com.genymobile.scrcpy.Server", version, "log_level=info", "list_apps=true", "cleanup=false"];
}

export interface CameraServerOptions {
  /** Camera facing when no explicit id is given. */
  readonly cameraFacing?: "front" | "back";
  /** A camera id from the phone, such as "0". */
  readonly cameraId?: string;
  /** Requested frame size, such as "1920x1080". */
  readonly cameraSize?: string;
  /** Aspect ratio instead of a size, such as "16:9". */
  readonly cameraAspectRatio?: string;
  readonly cameraFps: number;
  /** False for audio-only mode, which does not start the camera. Defaults to true. */
  readonly video?: boolean;
  readonly audio: boolean;
  readonly audioSource?: AudioSource;
  readonly bitRate?: number;
}

/** Arguments after `adb -s <serial> shell` for a camera session with no control socket. */
export function cameraShellArgs(version: string, scid: number, options: CameraServerOptions): string[] {
  const args = [
    `CLASSPATH=${DEVICE_SERVER_PATH}`,
    "app_process",
    "/",
    "com.genymobile.scrcpy.Server",
    version,
    `scid=${scid.toString(16).padStart(8, "0")}`,
    "log_level=info",
    "tunnel_forward=true",
    "control=false",
  ];
  if (options.video !== false) {
    args.push(
      "video_source=camera",
      `camera_fps=${options.cameraFps}`,
      `video_bit_rate=${options.bitRate ?? 8_000_000}`,
    );
    if (options.cameraId !== undefined) {
      args.push(`camera_id=${options.cameraId}`);
    } else {
      args.push(`camera_facing=${options.cameraFacing ?? "back"}`);
    }
    if (options.cameraSize !== undefined) {
      args.push(`camera_size=${options.cameraSize}`);
    } else if (options.cameraAspectRatio !== undefined) {
      args.push(`camera_ar=${options.cameraAspectRatio}`);
    }
  } else {
    args.push("video=false");
  }
  if (options.audio) {
    args.push("audio=true", `audio_source=${options.audioSource ?? "mic"}`, "audio_codec=raw");
    if (options.audioSource === "playback") args.push("audio_dup=true");
  } else {
    args.push("audio=false");
  }
  return args;
}

/** The local port from `adb forward tcp:0 ...`, which prints the port it picked. */
export function parseForwardPort(stdout: string): number {
  const port = Number.parseInt(stdout.trim(), 10);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(`adb forward returned no port: ${JSON.stringify(stdout.trim())}`);
  }
  return port;
}
