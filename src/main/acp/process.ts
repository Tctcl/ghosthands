import { spawn } from "node:child_process";
import type { Readable, Writable } from "node:stream";

/** A running ACP agent process. Tests pass fake stream-backed processes. */
export interface AcpProcess {
  readonly stdin: Writable | null;
  readonly stdout: Readable | null;
  readonly stderr: Readable | null;
  onExit(listener: (code: number | null) => void): void;
  onError(listener: (error: Error) => void): void;
  kill(): void;
}

export interface AcpSpawnOptions {
  readonly cwd: string;
}

/** Starts an agent with an argument array (never a shell string). */
export type AcpSpawner = (command: string, args: readonly string[], options: AcpSpawnOptions) => AcpProcess;

export const spawnAcpProcess: AcpSpawner = (command, args, options) => {
  const child = spawn(command, [...args], {
    cwd: options.cwd,
    windowsHide: true,
    stdio: ["pipe", "pipe", "pipe"],
  });
  // The stderr pipe is drained and discarded so an agent can never block on it.
  // Agent messages and prompts are never written to disk logs.
  child.stderr?.resume();
  return {
    stdin: child.stdin,
    stdout: child.stdout,
    stderr: child.stderr,
    onExit: (listener) => {
      child.once("exit", (code) => listener(code));
    },
    onError: (listener) => {
      child.once("error", (error) => listener(error));
    },
    kill: () => {
      try {
        if (!child.killed) child.kill();
      } catch {
        // The process is already gone.
      }
    },
  };
};
