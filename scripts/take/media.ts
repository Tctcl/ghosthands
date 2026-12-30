import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, unlinkSync, writeFileSync } from "node:fs";
import { IDLE_SECONDS } from "./schema.ts";

export interface ProcessResult {
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

export interface RunOptions {
  readonly cwd?: string;
  readonly timeoutMs?: number;
}

export type ProcessRunner = (program: string, args: readonly string[], options?: RunOptions) => Promise<ProcessResult>;

const MAX_OUTPUT = 2 * 1024 * 1024;

function missingTool(program: string): Error {
  if (program === "ffmpeg" || program === "ffprobe") {
    return new Error(`${program} was not found. Install ffmpeg and put it on PATH.`);
  }
  return new Error(`${program} was not found. Install it and put it on PATH.`);
}

/** Runs a program with an argument array (never a shell), with a timeout. */
export const runProcess: ProcessRunner = (program, args, options = {}) =>
  new Promise((resolve, reject) => {
    const child = spawn(program, [...args], {
      cwd: options.cwd,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";
    let settled = false;
    const finish = (fn: () => void): void => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      fn();
    };
    const timer =
      options.timeoutMs === undefined
        ? undefined
        : setTimeout(() => {
            child.kill();
            finish(() => reject(new Error(`${program} timed out after ${options.timeoutMs ?? 0} ms.`)));
          }, options.timeoutMs);
    timer?.unref();
    child.stdout?.on("data", (chunk: Buffer) => {
      if (stdout.length < MAX_OUTPUT) stdout += chunk.toString("utf8");
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      if (stderr.length < MAX_OUTPUT) stderr += chunk.toString("utf8");
    });
    child.once("error", (error: NodeJS.ErrnoException) => {
      finish(() => reject(error.code === "ENOENT" ? missingTool(program) : error));
    });
    child.once("exit", (code) => {
      finish(() => resolve({ code, stdout, stderr }));
    });
  });

/** Parses ffmpeg freezedetect's log lines into [start, end] intervals, in seconds. */
export function parseFreezedetect(text: string, durationSeconds?: number): [number, number][] {
  const durationFromText = (): number | undefined => {
    const match = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(text);
    if (match === null) return undefined;
    return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
  };
  const total = durationSeconds ?? durationFromText();
  const intervals: [number, number][] = [];
  let start: number | undefined;
  let duration: number | undefined;
  const push = (from: number, to: number): void => {
    if (to - from >= IDLE_SECONDS - 1e-6) {
      const roundedFrom = Math.round(from * 1000) / 1000;
      const roundedTo = Math.round(to * 1000) / 1000;
      if (roundedTo > roundedFrom) intervals.push([roundedFrom, roundedTo]);
    }
  };
  for (const line of text.split(/\r?\n/)) {
    const match = /lavfi\.freezedetect\.freeze_(start|end|duration):\s*(-?\d+(?:\.\d+)?)/.exec(line);
    if (match === null) continue;
    const value = Number(match[2]);
    if (!Number.isFinite(value)) continue;
    if (match[1] === "start") {
      if (start !== undefined) {
        const end = duration === undefined ? value : start + duration;
        push(start, end);
      }
      start = Math.max(0, value);
      duration = undefined;
    } else if (match[1] === "duration") {
      duration = Math.max(0, value);
    } else if (match[1] === "end" && start !== undefined) {
      push(start, value);
      start = undefined;
      duration = undefined;
    }
  }
  if (start !== undefined) {
    const end = total ?? (duration === undefined ? undefined : start + duration);
    if (end !== undefined) push(start, end);
  }
  return intervals;
}

export async function probeDuration(file: string, runner: ProcessRunner = runProcess): Promise<number> {
  const result = await runner("ffprobe", [
    "-v",
    "error",
    "-show_entries",
    "format=duration",
    "-of",
    "default=nokey=1:noprint_wrappers=1",
    file,
  ]);
  if (result.code !== 0) {
    throw new Error(`ffprobe couldn't read ${file}: ${result.stderr.trim() || "unknown error"}`);
  }
  const value = Number(result.stdout.trim());
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`ffprobe gave no length for ${file}.`);
  }
  return value;
}

export async function detectIdle(file: string, seconds?: number, runner: ProcessRunner = runProcess): Promise<[number, number][]> {
  const duration = seconds ?? (await probeDuration(file, runner));
  const result = await runner("ffmpeg", [
    "-hide_banner",
    "-nostats",
    "-i",
    file,
    "-an",
    "-vf",
    `freezedetect=n=-80dB:d=${IDLE_SECONDS}`,
    "-f",
    "null",
    "-",
  ]);
  if (result.code !== 0) {
    throw new Error(`ffmpeg freezedetect failed for ${file}: ${result.stderr.trim() || "unknown error"}`);
  }
  return parseFreezedetect(`${result.stderr}\n${result.stdout}`, duration);
}

export interface ProbedMedia {
  readonly seconds: number;
  readonly idle: readonly [number, number][];
}

export async function probeMedia(file: string, runner: ProcessRunner = runProcess): Promise<ProbedMedia> {
  const seconds = await probeDuration(file, runner);
  const idle = await detectIdle(file, seconds, runner);
  return { seconds, idle };
}

/** For the synchronous clip() call, when it gets a plain file path. */
export function probeMediaSync(file: string): ProbedMedia {
  const run = (program: string, args: readonly string[]): { readonly stdout: string; readonly stderr: string } => {
    const result = spawnSync(program, [...args], { encoding: "utf8", windowsHide: true, maxBuffer: 2 * 1024 * 1024 });
    if (result.error !== undefined) {
      if ((result.error as NodeJS.ErrnoException).code === "ENOENT") throw missingTool(program);
      throw result.error;
    }
    if (result.status !== 0) throw new Error(`${program} failed for ${file}: ${result.stderr.trim() || "unknown error"}`);
    return { stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
  };
  const durationText = run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=nokey=1:noprint_wrappers=1", file]);
  const seconds = Number(durationText.stdout.trim());
  if (!Number.isFinite(seconds) || seconds < 0) throw new Error(`ffprobe gave no length for ${file}.`);
  const freeze = run("ffmpeg", ["-hide_banner", "-nostats", "-i", file, "-an", "-vf", `freezedetect=n=-80dB:d=${IDLE_SECONDS}`, "-f", "null", "-"]);
  return { seconds, idle: parseFreezedetect(`${freeze.stderr}\n${freeze.stdout}`, seconds) };
}

function concatPath(path: string): string {
  return path.replace(/\\/g, "/").replace(/'/g, "'\\''");
}

export interface FrameTiming {
  readonly file: string;
  readonly seconds: number;
}

export async function encodeFrames(
  frames: readonly FrameTiming[],
  output: string,
  runner: ProcessRunner = runProcess,
): Promise<void> {
  const last = frames.at(-1);
  if (last === undefined) throw new Error("There are no frames to encode.");
  const listPath = `${output}.frames.txt`;
  const lines: string[] = [];
  for (const frame of frames) {
    lines.push(`file '${concatPath(frame.file)}'`, `duration ${Math.max(0.001, frame.seconds).toFixed(6)}`);
  }
  lines.push(`file '${concatPath(last.file)}'`);
  try {
    writeFileSync(listPath, lines.join("\n") + "\n", "utf8");
    const result = await runner("ffmpeg", [
      "-hide_banner",
      "-loglevel",
      "error",
      "-y",
      "-f",
      "concat",
      "-safe",
      "0",
      "-i",
      listPath,
      "-fps_mode",
      "cfr",
      "-r",
      "30",
      "-vf",
      "scale=trunc(iw/2)*2:trunc(ih/2)*2",
      "-pix_fmt",
      "yuv420p",
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "23",
      "-movflags",
      "+faststart",
      output,
    ]);
    if (result.code !== 0) {
      throw new Error(`ffmpeg couldn't encode the browser frames: ${result.stderr.trim() || "unknown error"}`);
    }
  } finally {
    try {
      unlinkSync(listPath);
    } catch {
      // The list is only a helper.
    }
  }
}

export async function concatVideos(
  files: readonly string[],
  output: string,
  runner: ProcessRunner = runProcess,
): Promise<void> {
  const first = files[0];
  if (first === undefined) throw new Error("There are no parts to join.");
  if (files.length === 1) {
    copyFileSync(first, output);
    return;
  }
  const listPath = `${output}.concat.txt`;
  try {
    writeFileSync(listPath, files.map((file) => `file '${concatPath(file)}'`).join("\n") + "\n", "utf8");
    const result = await runner("ffmpeg", [
      "-hide_banner",
      "-loglevel",
      "error",
      "-y",
      "-f",
      "concat",
      "-safe",
      "0",
      "-i",
      listPath,
      "-c",
      "copy",
      output,
    ]);
    if (result.code !== 0) {
      throw new Error(`ffmpeg couldn't join the screen recording parts: ${result.stderr.trim() || "unknown error"}`);
    }
  } finally {
    try {
      unlinkSync(listPath);
    } catch {
      // The list is only a helper.
    }
  }
}
