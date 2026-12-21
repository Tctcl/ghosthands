import { execFile } from "node:child_process";
import { parseDevices, type Device } from "../shared/devices.js";

/** Thrown when adb exits with an error, times out, or cannot be started. */
export class AdbError extends Error {
  override name = "AdbError";
}

/** Runs adb with the given arguments and resolves with stdout. */
export type AdbRunner = (args: readonly string[]) => Promise<Buffer>;

/** A runner that calls adb through execFile (never a shell), with a timeout. */
export function createAdbRunner(adbPath: string, timeoutMs = 10_000): AdbRunner {
  return (args) =>
    new Promise<Buffer>((resolve, reject) => {
      execFile(
        adbPath,
        [...args],
        { encoding: "buffer", timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024, windowsHide: true },
        (error, stdout, stderr) => {
          if (error === null) {
            resolve(stdout);
            return;
          }
          const detail = stderr.toString("utf8").trim();
          let reason: string;
          if (error.code === "ENOENT") {
            reason = "adb was not found. Install Android platform tools, or set ADB_PATH to adb's full path.";
          } else if (error.killed === true) {
            reason = `adb timed out after ${timeoutMs} ms.`;
          } else {
            reason = `adb ${args.join(" ")} failed${typeof error.code === "number" ? ` with code ${error.code}` : ""}.`;
          }
          reject(new AdbError(detail === "" ? reason : `${reason} ${detail}`, { cause: error }));
        },
      );
    });
}

export async function listDevices(run: AdbRunner): Promise<Device[]> {
  return parseDevices((await run(["devices", "-l"])).toString("utf8"));
}
