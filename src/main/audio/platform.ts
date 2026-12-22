import { join } from "node:path";
import { win32 as pathWin32 } from "node:path";
import { findExecutableOnPath } from "../camera/detect.js";
import { spawnCommand, type SpawnCommand } from "../camera/process.js";
import type { CaptureResolution } from "./phone-speaker.js";

export const WINDOWS_AUDIO_HELPER_EXECUTABLE = "ghosthands-audio-helper.exe";
export const PHONE_AUDIO_DEX_RESOURCE = "phone-audio.dex";

export interface AudioHelperPathOptions {
  readonly packaged: boolean;
  readonly resourcesPath: string;
  readonly appPath: string;
}

/** Packaged builds read the helper beside the camera helper; development uses Cargo's release folder. */
export function resolveWindowsAudioHelperPath(options: AudioHelperPathOptions): string {
  if (options.packaged) {
    return pathWin32.join(options.resourcesPath, "camera-helper", WINDOWS_AUDIO_HELPER_EXECUTABLE);
  }
  return pathWin32.join(
    options.appPath,
    "native",
    "camera-helper",
    "target",
    "release",
    WINDOWS_AUDIO_HELPER_EXECUTABLE,
  );
}

/** The built phone audio dex: resources/phone-audio.dex in development, extraResources when packaged. */
export function resolvePhoneAudioDexPath(options: {
  readonly packaged: boolean;
  readonly resourcesPath: string;
  readonly appPath: string;
}): string {
  if (options.packaged) return join(options.resourcesPath, PHONE_AUDIO_DEX_RESOURCE);
  return join(options.appPath, "resources", PHONE_AUDIO_DEX_RESOURCE);
}

/** parec arguments for the default output monitor, writing raw 48 kHz stereo s16le PCM. */
export function parecMonitorArgs(monitor = "@DEFAULT_MONITOR@"): readonly string[] {
  return ["--raw", "--format=s16le", "--rate=48000", "--channels=2", `--device=${monitor}`];
}

export interface CaptureResolverOptions {
  readonly platform: string;
  readonly pathEnv: string | undefined;
  readonly exists: (path: string) => boolean;
  readonly windowsHelperPath: string | undefined;
  readonly spawn?: SpawnCommand;
  readonly log?: (line: string) => void;
  readonly monitor?: string | undefined;
}

/** Builds the platform capture source for Phone speaker: WASAPI loopback or parec monitor. */
export function createCaptureResolver(options: CaptureResolverOptions): () => Promise<CaptureResolution> {
  const spawn = options.spawn ?? spawnCommand;
  return async () => {
    if (options.platform === "win32") {
      const helperPath = options.windowsHelperPath;
      if (helperPath === undefined || helperPath.trim() === "") {
        return {
          ok: false,
          error:
            "The Windows audio helper path is not configured. Reinstall Ghosthands, or build native/camera-helper with cargo build --release.",
        };
      }
      if (!options.exists(helperPath)) {
        return {
          ok: false,
          error: `The Windows audio helper was not found at ${helperPath}. Build native/camera-helper with cargo build --release, or reinstall Ghosthands.`,
        };
      }
      return {
        ok: true,
        spawn: () => {
          const child = spawn(helperPath, ["capture-loopback"]);
          child.stderr?.on("data", (chunk: Buffer | string) => {
            const line = chunk.toString().trimEnd();
            if (line !== "") options.log?.(`[audio helper] ${line}`);
          });
          return child;
        },
      };
    }
    if (options.platform === "linux") {
      const parec = findExecutableOnPath("parec", options.pathEnv, "linux", options.exists);
      if (parec === undefined) {
        return {
          ok: false,
          error: "parec was not found on PATH. Install PipeWire's tools (for example pipewire-bin or pulseaudio-utils), then try again.",
        };
      }
      const args = parecMonitorArgs(options.monitor);
      return {
        ok: true,
        spawn: () => {
          const child = spawn(parec, args);
          child.stderr?.on("data", (chunk: Buffer | string) => {
            const line = chunk.toString().trimEnd();
            if (line !== "") options.log?.(`[parec] ${line}`);
          });
          return child;
        },
      };
    }
    return {
      ok: false,
      error: "Phone speaker is available on Windows and Linux only.",
    };
  };
}
