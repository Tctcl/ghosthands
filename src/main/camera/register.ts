import { execFile } from "node:child_process";
import type { CameraActionResult } from "../../shared/camera.js";
import { helperDllPath } from "./windows-helper.js";

/** Adds the virtual camera for the current Windows account, only when the user clicks the action. */

export interface CameraRegisterEnvironment {
  readonly platform: string;
  readonly helperPath: string;
  readonly exists: (path: string) => boolean;
  readonly run?: (file: string, args: readonly string[], timeoutMs: number) => Promise<void>;
}

function execFileRun(file: string, args: readonly string[], timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(file, [...args], { timeout: timeoutMs, windowsHide: true }, (error) => {
      if (error === null) resolve();
      else reject(error);
    });
  });
}

export async function registerWindowsCameraHelper(env: CameraRegisterEnvironment): Promise<CameraActionResult> {
  if (env.platform !== "win32") {
    return { ok: false, error: "Only Windows needs the virtual camera to be added." };
  }
  if (env.helperPath.trim() === "" || !env.exists(env.helperPath) || !env.exists(helperDllPath(env.helperPath))) {
    return {
      ok: false,
      error:
        "The Windows camera helper was not found. Reinstall Ghosthands, or build native/camera-helper with cargo build --release.",
    };
  }
  try {
    await (env.run ?? execFileRun)(env.helperPath, ["register"], 15_000);
    return { ok: true };
  } catch {
    return { ok: false, error: "Windows did not accept the virtual camera. Restart Ghosthands, then try again." };
  }
}
