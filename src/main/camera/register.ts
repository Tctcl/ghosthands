import { execFile } from "node:child_process";
import { win32 as pathWin32 } from "node:path";
import type { CameraActionResult } from "../../shared/camera.js";
import { HELPER_DLL } from "./windows-helper.js";

/** Runs the Windows camera helper's register command elevated, only when the user clicks the action. */

export interface CameraRegisterEnvironment {
  readonly platform: string;
  readonly helperPath: string;
  readonly exists: (path: string) => boolean;
  readonly run?: (file: string, args: readonly string[], timeoutMs: number) => Promise<void>;
}

export function helperDllFor(helperPath: string): string {
  return pathWin32.join(pathWin32.dirname(helperPath), HELPER_DLL);
}

/** PowerShell arguments for Start-Process -Verb RunAs. Never a shell string. */
export function buildCameraRegisterArgs(helperPath: string): string[] {
  const escaped = helperPath.replaceAll("'", "''");
  const script =
    `$process = Start-Process -FilePath '${escaped}' -ArgumentList 'register' -Verb RunAs -Wait -PassThru; ` +
    "if ($null -eq $process) { exit 1 }; exit $process.ExitCode";
  return ["-NoProfile", "-NonInteractive", "-Command", script];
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
    return { ok: false, error: "The virtual camera registration is only needed on Windows." };
  }
  if (env.helperPath.trim() === "" || !env.exists(env.helperPath)) {
    return {
      ok: false,
      error:
        "The Windows camera helper was not found. Reinstall Ghosthands, or build native/camera-helper with cargo build --release.",
    };
  }
  if (!env.exists(helperDllFor(env.helperPath))) {
    return {
      ok: false,
      error:
        "The Windows camera helper DLL was not found. Reinstall Ghosthands, or build native/camera-helper with cargo build --release.",
    };
  }
  try {
    await (env.run ?? execFileRun)("powershell.exe", buildCameraRegisterArgs(env.helperPath), 120_000);
    return { ok: true };
  } catch {
    return {
      ok: false,
      error:
        'Registering the camera needs administrator approval. Click the button again and approve the Windows prompt. If it still fails, run "ghosthands-camera-helper register" from an administrator command prompt.',
    };
  }
}
