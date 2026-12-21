import { spawn } from "node:child_process";
import type { Readable, Writable } from "node:stream";

/** The part of a child process the camera backends use. Tests pass fakes. */
export interface SpawnedProcess {
  readonly stdin: Writable | null;
  readonly stdout: Readable | null;
  readonly stderr: Readable | null;
  once(event: "exit", listener: (code: number | null) => void): unknown;
  once(event: "error", listener: (error: Error) => void): unknown;
  kill(): boolean;
}

/** Starts a helper with an argument array (never a shell string). */
export type SpawnCommand = (command: string, args: readonly string[]) => SpawnedProcess;

export const spawnCommand: SpawnCommand = (command, args) =>
  spawn(command, [...args], { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
