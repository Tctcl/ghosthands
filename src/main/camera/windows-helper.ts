import { execFile } from "node:child_process";
import { win32 as pathWin32 } from "node:path";
import { CAMERA_GUIDE_URL, type Availability } from "../../shared/camera.js";
import type { CameraFrame, VideoFormat, VirtualCameraBackend } from "./backend.js";
import { HelperClient } from "./helper-client.js";
import type { SpawnCommand, SpawnedProcess } from "./process.js";

export const HELPER_EXECUTABLE = "ghosthands-camera-helper.exe";
export const HELPER_DLL = "ghosthands_camera_helper.dll";
export const HELPER_RESOURCE_DIR = "camera-helper";

/** Matches native/camera-helper/src/registration.rs. */
export const DIRECTSHOW_FILTER_CLSID = "{6A3E9D22-5E4B-4C7A-9A1D-2F6B7C8D9E02}";

export interface HelperPathOptions {
  readonly packaged: boolean;
  readonly resourcesPath: string;
  readonly appPath: string;
}

/** Packaged builds read extraResources/camera-helper; development uses the Cargo release output. */
export function resolveWindowsCameraHelperPath(options: HelperPathOptions): string {
  if (options.packaged) {
    return pathWin32.join(options.resourcesPath, HELPER_RESOURCE_DIR, HELPER_EXECUTABLE);
  }
  return pathWin32.join(options.appPath, "native", "camera-helper", "target", "release", HELPER_EXECUTABLE);
}

export function helperDllPath(helperPath: string): string {
  return pathWin32.join(pathWin32.dirname(helperPath), HELPER_DLL);
}

/**
 * Whether this account's registration points at `dllPath`. A copy of Ghosthands that was moved or
 * replaced counts as not registered, so the app offers to add the camera again.
 * Runs reg.exe with an argument array, never through a shell. Resolves false on any error.
 */
export function queryCameraRegistered(dllPath: string): Promise<boolean> {
  return new Promise((resolve) => {
    execFile(
      "reg.exe",
      ["query", `HKCU\\Software\\Classes\\CLSID\\${DIRECTSHOW_FILTER_CLSID}\\InprocServer32`, "/ve"],
      { encoding: "utf8", timeout: 3_000, windowsHide: true },
      (error, stdout) => resolve(error === null && registrationPointsAt(stdout, dllPath)),
    );
  });
}

/** Reads reg.exe output such as "    (Default)    REG_SZ    C:\\app\\helper.dll". */
export function registrationPointsAt(output: string, dllPath: string): boolean {
  const value = /REG_SZ\s+(.+?)\s*$/m.exec(output)?.[1];
  return value !== undefined && value.toLowerCase() === dllPath.toLowerCase();
}

export interface WindowsHelperCameraEnvironment {
  readonly helperPath: string | undefined;
  readonly exists: (path: string) => boolean;
  readonly spawn: SpawnCommand;
  readonly isRegistered?: ((dllPath: string) => Promise<boolean>) | undefined;
  readonly guideUrl?: string | undefined;
  readonly log?: ((line: string) => void) | undefined;
}

/** Windows virtual camera: the native helper decodes the video, and a DirectShow filter shows it in other programs. */
export class WindowsHelperCameraBackend implements VirtualCameraBackend {
  readonly kind = "directshow";
  private client: HelperClient | undefined;
  private child: SpawnedProcess | undefined;
  private format: VideoFormat | undefined;
  private started = false;

  constructor(private readonly env: WindowsHelperCameraEnvironment) {}

  private unavailable(reason: string): Availability {
    return {
      available: false,
      backend: this.kind,
      reason,
      guideUrl: this.env.guideUrl ?? CAMERA_GUIDE_URL,
    };
  }

  private async registered(dllPath: string): Promise<boolean> {
    const check = this.env.isRegistered ?? queryCameraRegistered;
    try {
      return await check(dllPath);
    } catch {
      return false;
    }
  }

  async available(): Promise<Availability> {
    const helperPath = this.env.helperPath;
    if (helperPath === undefined || helperPath.trim() === "") {
      return this.unavailable("The Windows camera helper path is not configured. Reinstall Ghosthands.");
    }
    if (!this.env.exists(helperPath)) {
      return this.unavailable(
        `The Windows camera helper was not found at ${helperPath}. Build native/camera-helper with cargo build --release, or reinstall Ghosthands.`,
      );
    }
    const dllPath = helperDllPath(helperPath);
    if (!this.env.exists(dllPath)) {
      return this.unavailable(
        `The Windows camera helper DLL was not found at ${dllPath}. Build native/camera-helper with cargo build --release, or reinstall Ghosthands.`,
      );
    }
    if (!(await this.registered(dllPath))) {
      return this.unavailable("The virtual camera is not added to Windows yet. Choose Add virtual camera on the Audio routing page, under Set up the virtual camera and mic.");
    }
    return { available: true, backend: this.kind };
  }

  async start(format: VideoFormat): Promise<void> {
    const state = await this.available();
    if (!state.available) throw new Error(state.reason ?? "The Windows virtual camera helper is not available.");
    const helperPath = this.env.helperPath;
    if (helperPath === undefined) throw new Error("The Windows camera helper path is not configured. Reinstall Ghosthands.");
    if (format.width <= 0 || format.height <= 0 || format.fps <= 0) {
      throw new Error("The virtual camera needs a positive width, height and frame rate.");
    }

    const pixelFormat = format.pixelFormat ?? "nv12";
    const child = this.env.spawn(helperPath, ["--backend", this.kind]);
    child.stderr?.on("data", (chunk: Buffer | string) => {
      const line = chunk.toString().trimEnd();
      if (line !== "") this.env.log?.(`[camera helper] ${line}`);
    });
    child.stdin?.on("error", () => undefined);

    let client: HelperClient;
    try {
      client = new HelperClient(child);
    } catch (error) {
      child.kill();
      throw error instanceof Error ? error : new Error(String(error));
    }
    try {
      await client.start({
        width: format.width,
        height: format.height,
        fps: format.fps,
        pixelFormat,
      });
    } catch (error) {
      child.kill();
      throw error instanceof Error ? error : new Error(String(error));
    }

    this.client = client;
    this.child = child;
    this.format = { ...format, pixelFormat };
    this.started = true;

    const clear = (): void => {
      if (this.child === child) {
        this.child = undefined;
        this.client = undefined;
        this.format = undefined;
        this.started = false;
      }
    };
    child.once("exit", (code) => {
      const wasRunning = this.child === child;
      clear();
      if (wasRunning) {
        this.env.log?.(`The Windows camera helper stopped${code === null ? "" : ` with code ${code}`}.`);
      }
    });
    child.once("error", (error) => {
      const wasRunning = this.child === child;
      clear();
      if (wasRunning) this.env.log?.(`The Windows camera helper stopped: ${error.message}`);
    });
  }

  pushFrame(frame: CameraFrame): void {
    const client = this.client;
    if (!this.started || client === undefined) throw new Error("Start the Windows virtual camera backend first.");
    const expected = this.format?.pixelFormat ?? "nv12";
    const format = frame.format ?? "nv12";
    if (format !== expected) throw new Error(`The Windows virtual camera expects ${expected} frames, not ${format}.`);
    client.pushFrame(frame.data);
  }

  async stop(): Promise<void> {
    const client = this.client;
    const child = this.child;
    this.client = undefined;
    this.child = undefined;
    this.format = undefined;
    this.started = false;
    if (client === undefined) {
      if (child !== undefined) child.kill();
      return;
    }
    try {
      await client.stop();
    } catch (error) {
      this.env.log?.(`The Windows camera helper did not stop cleanly: ${error instanceof Error ? error.message : String(error)}`);
      if (child !== undefined && client.exitStatus() === undefined) child.kill();
    }
  }

  currentFormat(): VideoFormat | undefined {
    return this.format;
  }
}
