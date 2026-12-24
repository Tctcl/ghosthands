import { execFile, spawn, type ChildProcessByStdio } from "node:child_process";
import type { Readable, Writable } from "node:stream";
import { parseDevices, type Device } from "../shared/devices.js";

/** Thrown when adb exits with an error, times out, or cannot be started. */
export class AdbError extends Error {
  override name = "AdbError";
}

export interface RunOptions {
  /** Defaults to the runner's timeout. Pushing over Wi-Fi can need longer. */
  readonly timeoutMs?: number;
  /** Most stdout bytes to accept before failing. Defaults to 64 MB. */
  readonly maxBuffer?: number;
  /** Stops the adb process when the copy is paused, cancelled or the phone disconnects. */
  readonly signal?: AbortSignal;
}

/** Runs adb with the given arguments and resolves with stdout. */
export type AdbRunner = (args: readonly string[], options?: RunOptions) => Promise<Buffer>;

const NOT_FOUND = "adb was not found. Install Android platform tools, or set ADB_PATH to adb's full path.";

/** A runner that calls adb through execFile (never a shell), with a timeout. */
export function createAdbRunner(adbPath: string, defaultTimeoutMs = 10_000): AdbRunner {
  return (args, options) =>
    new Promise<Buffer>((resolve, reject) => {
      const timeout = options?.timeoutMs ?? defaultTimeoutMs;
      const maxBuffer = options?.maxBuffer ?? 64 * 1024 * 1024;
      const signal = options?.signal;
      if (signal?.aborted === true) {
        reject(new AdbError("adb was stopped before it started."));
        return;
      }
      const child = execFile(
        adbPath,
        [...args],
        { encoding: "buffer", timeout, maxBuffer, windowsHide: true },
        (error, stdout, stderr) => {
          signal?.removeEventListener("abort", onAbort);
          if (error === null) {
            resolve(stdout);
            return;
          }
          const detail = stderr.toString("utf8").trim();
          let reason: string;
          if (error.code === "ENOENT") {
            reason = NOT_FOUND;
          } else if (signal?.aborted === true) {
            reason = "adb was stopped.";
          } else if (error.killed === true) {
            reason = `adb timed out after ${timeout} ms.`;
          } else {
            reason = `adb ${args.join(" ")} failed${typeof error.code === "number" ? ` with code ${error.code}` : ""}.`;
          }
          reject(new AdbError(detail === "" ? reason : `${reason} ${detail}`, { cause: error }));
        },
      );
      const onAbort = (): void => {
        child.kill();
      };
      signal?.addEventListener("abort", onAbort, { once: true });
    });
}

/** A long-running adb process, such as the scrcpy server started through `adb shell`. */
export interface AdbProcess {
  readonly stdout: Readable | null;
  readonly stderr: Readable | null;
  once(event: "exit", listener: (code: number | null) => void): unknown;
  once(event: "error", listener: (error: Error) => void): unknown;
  kill(): boolean;
}

/** Starts adb with an argument array (never a shell). It runs until it exits or is killed. */
export type AdbSpawner = (args: readonly string[]) => AdbProcess;

export function createAdbSpawner(adbPath: string): AdbSpawner {
  return (args) => spawn(adbPath, [...args], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
}

/** Like createAdbSpawner, but the process also takes input, for the screen reader helper. */
export function createAdbTalker(adbPath: string): (args: readonly string[]) => ChildProcessByStdio<Writable, Readable, null> {
  return (args) => spawn(adbPath, [...args], { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
}

export async function listDevices(run: AdbRunner): Promise<Device[]> {
  return parseDevices((await run(["devices", "-l"])).toString("utf8"));
}
