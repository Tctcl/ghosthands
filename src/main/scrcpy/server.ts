import { randomInt } from "node:crypto";

/** Where the server jar is pushed on the device. */
export const DEVICE_SERVER_PATH = "/data/local/tmp/ghosthands-scrcpy-server.jar";

export interface VideoOptions {
  /** Longest side of the video in pixels; 0 keeps the device's size. */
  readonly maxSize: number;
  readonly maxFps: number;
  readonly bitRate: number;
}

export const DEFAULT_VIDEO_OPTIONS: VideoOptions = { maxSize: 1920, maxFps: 60, bitRate: 8_000_000 };

/** A random session id: 31 bits, as scrcpy uses. */
export function randomScid(): number {
  return randomInt(0, 0x7fffffff);
}

export function socketName(scid: number): string {
  return `scrcpy_${scid.toString(16).padStart(8, "0")}`;
}

/** Arguments after `adb -s <serial> shell` that start the server for one main-screen session. */
export function serverShellArgs(version: string, scid: number, video: VideoOptions): string[] {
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
    `max_size=${video.maxSize}`,
    `max_fps=${video.maxFps}`,
    `video_bit_rate=${video.bitRate}`,
  ];
}

/** The local port from `adb forward tcp:0 ...`, which prints the port it picked. */
export function parseForwardPort(stdout: string): number {
  const port = Number.parseInt(stdout.trim(), 10);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(`adb forward returned no port: ${JSON.stringify(stdout.trim())}`);
  }
  return port;
}
