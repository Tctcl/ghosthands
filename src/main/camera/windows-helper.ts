import { execFile } from "node:child_process";
import { win32 as pathWin32 } from "node:path";
import { CAMERA_GUIDE_URL, type Availability } from "../../shared/camera.js";
import type { CameraFrame, VideoFormat, VirtualCameraBackend } from "./backend.js";
import { HelperClient } from "./helper-client.js";
import type { SpawnCommand, SpawnedProcess } from "./process.js";

export type WindowsCameraHelperKind = "mf" | "directshow";

export const HELPER_EXECUTABLE = "ghosthands-camera-helper.exe";
export const HELPER_DLL = "ghosthands_camera_helper.dll";
export const HELPER_RESOURCE_DIR = "camera-helper";

/** Matches native/camera-helper/src/registration.rs. */
export const MF_SOURCE_CLSID = "{6A3E9D22-5E4B-4C7A-9A1D-2F6B7C8D9E01}";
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

export function clsidForKind(kind: WindowsCameraHelperKind): string {
  return kind === "mf" ? MF_SOURCE_CLSID : DIRECTSHOW_FILTER_CLSID;
}

/** Reads HKLM with reg.exe and an argument array, never through a shell. Resolves false on any error. */
export function queryClsidRegistered(clsid: string): Promise<boolean> {
  return new Promise((resolve) => {
    execFile(
      "reg.exe",
      ["query", `HKLM\\Software\\Classes\\CLSID\\${clsid}`, "/ve"],
      { encoding: "utf8", timeout: 3_000, windowsHide: true },
      (error) => resolve(error === null),
    );
  });
}

export interface WindowsHelperCameraEnvironment {
  readonly kind: WindowsCameraHelperKind;
  readonly helperPath: string | undefined;
  readonly exists: (path: string) => boolean;
  readonly spawn: SpawnCommand;
  readonly isRegistered?: ((kind: WindowsCameraHelperKind) => Promise<boolean>) | undefined;
  readonly guideUrl?: string | undefined;
  readonly log?: ((line: string) => void) | undefined;
}

/** Windows 11 Media Foundation or Windows 10 DirectShow virtual camera through the native helper. */
export class WindowsHelperCameraBackend implements VirtualCameraBackend {
  readonly kind: WindowsCameraHelperKind;
  private client: HelperClient | undefined;
  private child: SpawnedProcess | undefined;
  private format: VideoFormat | undefined;
  private started = false;

  constructor(private readonly env: WindowsHelperCameraEnvironment) {
    this.kind = env.kind;
  }

  private unavailable(reason: string): Availability {
    return {
      available: false,
      backend: this.kind,
      reason,
      guideUrl: this.env.guideUrl ?? CAMERA_GUIDE_URL,
    };
  }

  private async registered(): Promise<boolean> {
    const check = this.env.isRegistered ?? ((kind: WindowsCameraHelperKind) => queryClsidRegistered(clsidForKind(kind)));
    try {
      return await check(this.kind);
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
    if (!(await this.registered())) {
      return this.unavailable(
        this.kind === "directshow"
          ? "The Ghosthands Camera is not registered. Run ghosthands-camera-helper register from an administrator command prompt, or reinstall Ghosthands. Media Foundation-only apps such as the Windows Camera app will not see the DirectShow camera."
          : "The Ghosthands Camera is not registered. Run ghosthands-camera-helper register from an administrator command prompt, or reinstall Ghosthands.",
      );
    }
    return { available: true, backend: this.kind };
  }

  async start(format: VideoFormat): Promise<void> {
    const state = await this.available();
    if (!state.available) throw new Error(state.reason ?? "The Windows virtual camera helper is not available.");
    const helperPath = this.env.helperPath;
    if (helperPath === undefined) throw new Error("The Windows camera helper path is not configured. Reinstall Ghosthands.");
    if ((format.pixelFormat ?? "nv12") !== "nv12") {
      throw new Error("The Windows camera helper expects nv12 frames.");
    }
    if (format.width <= 0 || format.height <= 0 || format.fps <= 0) {
      throw new Error("The virtual camera needs a positive width, height and frame rate.");
    }

    const friendlyName = format.name?.trim();
    const args = [
      "--backend",
      this.kind,
      ...(friendlyName === undefined || friendlyName === "" ? [] : ["--name", friendlyName]),
    ];
    const child = this.env.spawn(helperPath, args);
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
        pixelFormat: "nv12",
      });
    } catch (error) {
      child.kill();
      throw error instanceof Error ? error : new Error(String(error));
    }

    this.client = client;
    this.child = child;
    this.format = { ...format, pixelFormat: "nv12" };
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
    const format = frame.format ?? "nv12";
    if (format !== "nv12") {
      throw new Error(`The Windows virtual camera expects nv12 frames, not ${format}.`);
    }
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
