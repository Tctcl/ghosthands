import { randomUUID } from "node:crypto";

/** The only module in scripts/take that reads process.env. */

export function takeRoot(): string | undefined {
  const value = process.env["GHOSTHANDS_TAKE"]?.trim();
  return value === undefined || value === "" ? undefined : value;
}

export function takeEnabled(): boolean {
  return takeRoot() !== undefined;
}

export function currentRunId(): string | undefined {
  if (!takeEnabled()) return undefined;
  const value = process.env["GHOSTHANDS_TAKE_RUN"]?.trim();
  return value === undefined || value === "" ? undefined : value;
}

export function ensureRunId(): string | undefined {
  if (!takeEnabled()) return undefined;
  const existing = currentRunId();
  if (existing !== undefined) return existing;
  const id = randomUUID();
  process.env["GHOSTHANDS_TAKE_RUN"] = id;
  return id;
}

export interface TakeRunConfig {
  readonly enabled: boolean;
  readonly root: string | undefined;
  readonly runId: string | undefined;
}

/** Called by the Vitest configs: makes one run id for the main process and its workers. */
export function prepareTakeRun(): TakeRunConfig {
  const root = takeRoot();
  if (root === undefined) return { enabled: false, root: undefined, runId: undefined };
  const runId = ensureRunId();
  return { enabled: true, root, runId };
}

export function adbExecutable(): string {
  const value = process.env["ADB_PATH"]?.trim();
  return value === undefined || value === "" ? "adb" : value;
}

export function takeEnvironment(root: string, runId: string): NodeJS.ProcessEnv {
  return { ...process.env, GHOSTHANDS_TAKE: root, GHOSTHANDS_TAKE_RUN: runId };
}

export function windowsComSpec(): string {
  const value = process.env["ComSpec"]?.trim();
  return value === undefined || value === "" ? "cmd.exe" : value;
}
