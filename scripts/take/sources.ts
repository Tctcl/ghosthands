import { execFile, spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, rmSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { adbExecutable, takeEnabled } from "./env.ts";
import { concatVideos, encodeFrames, probeMedia, type FrameTiming } from "./media.ts";

export interface ClipResult {
  readonly file: string;
  readonly seconds: number;
  readonly idle?: readonly (readonly [number, number])[];
  /** Removes temporary files after the take has copied the clip. Not for a user's own file. */
  readonly dispose?: () => void;
}

export interface Source {
  start(): Promise<void>;
  stop(): Promise<ClipResult | undefined>;
}

export interface MediaTools {
  probe(file: string): Promise<{ readonly seconds: number; readonly idle: readonly [number, number][] }>;
  encodeFrames(frames: readonly FrameTiming[], output: string): Promise<void>;
  concat(files: readonly string[], output: string): Promise<void>;
}

export const defaultMediaTools: MediaTools = {
  probe: (file) => probeMedia(file),
  encodeFrames: (frames, output) => encodeFrames(frames, output),
  concat: (files, output) => concatVideos(files, output),
};

function inactiveSource(): Source {
  return {
    start: () => Promise.resolve(),
    stop: () => Promise.resolve(undefined),
  };
}

function missingAdb(): Error {
  return new Error("adb was not found. Install Android platform tools, or set ADB_PATH to adb's full path.");
}

export interface AdbProcess {
  onExit(listener: (code: number | null) => void): void;
  onError(listener: (error: Error) => void): void;
  kill(): boolean;
}

export type AdbSpawner = (args: readonly string[]) => AdbProcess;

function wrapAdbProcess(child: ChildProcess): AdbProcess {
  let exited = false;
  let exitCode: number | null = null;
  let failure: Error | undefined;
  const exitListeners: ((code: number | null) => void)[] = [];
  const errorListeners: ((error: Error) => void)[] = [];
  child.once("exit", (code) => {
    exited = true;
    exitCode = code;
    for (const listener of exitListeners) listener(code);
  });
  child.once("error", (error) => {
    failure = error;
    for (const listener of errorListeners) listener(error);
  });
  return {
    onExit: (listener) => {
      if (exited) listener(exitCode);
      else exitListeners.push(listener);
    },
    onError: (listener) => {
      if (failure !== undefined) listener(failure);
      else errorListeners.push(listener);
    },
    kill: () => child.kill(),
  };
}

function spawnAdb(adbPath: string): AdbSpawner {
  return (args) => wrapAdbProcess(spawn(adbPath, [...args], { stdio: ["ignore", "ignore", "pipe"], windowsHide: true }));
}

export function runAdb(adbPath: string, args: readonly string[], timeoutMs = 10_000): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    execFile(
      adbPath,
      [...args],
      { encoding: "buffer", timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024, windowsHide: true },
      (error, stdout, stderr) => {
        if (error === null) {
          resolve(Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout));
          return;
        }
        const detail = (Buffer.isBuffer(stderr) ? stderr : Buffer.from(stderr)).toString("utf8").trim();
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
          reject(missingAdb());
          return;
        }
        const reason = error.killed === true ? `adb timed out after ${timeoutMs} ms.` : `adb ${args.join(" ")} failed.`;
        reject(new Error(detail === "" ? reason : `${reason} ${detail}`, { cause: error }));
      },
    );
  });
}

export interface PhoneScreenOptions {
  readonly adbPath?: string;
  readonly runAdb?: (args: readonly string[], timeoutMs?: number) => Promise<Buffer>;
  readonly spawnAdb?: AdbSpawner;
  /** Android's screenrecord limit is 3 minutes. Shorter parts are for tests. */
  readonly partSeconds?: number;
  readonly remoteDir?: string;
  readonly media?: MediaTools;
  readonly tempFolder?: () => string;
  readonly exitWaitMs?: number;
  readonly now?: () => number;
}

interface RunningPart {
  readonly remote: string;
  readonly local: string;
  readonly child: AdbProcess;
  readonly exited: Promise<number | null>;
  error: Error | undefined;
  finished: boolean;
  finishPromise: Promise<void> | undefined;
}

const SERIAL = /^[A-Za-z0-9._:-]+$/;
const MAX_PART_SECONDS = 180;

const ignoreExit = (): void => undefined;

function waitFor(promise: Promise<unknown>, ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      settled = true;
      resolve(false);
    }, ms);
    timer.unref?.();
    promise.then(
      () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(true);
      },
      () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(false);
      },
    );
  });
}

/**
 * Records the phone's screen with `adb shell screenrecord` into the phone's temporary folder,
 * pulls it, and deletes it there. It never starts without the serial the caller passes.
 */
export function phoneScreen(serial: string, options: PhoneScreenOptions = {}): Source {
  if (typeof serial !== "string" || serial.length === 0 || serial.length > 200 || !SERIAL.test(serial)) {
    throw new Error("phoneScreen needs the serial of a phone. Pass one from the caller; it never picks a phone itself.");
  }
  if (!takeEnabled()) return inactiveSource();
  const adbPath = options.adbPath ?? adbExecutable();
  const run = options.runAdb ?? ((args: readonly string[], timeoutMs?: number) => runAdb(adbPath, args, timeoutMs));
  const spawnRecorder = options.spawnAdb ?? spawnAdb(adbPath);
  const media = options.media ?? defaultMediaTools;
  const partLimit = Math.max(1, Math.min(MAX_PART_SECONDS, Math.floor(options.partSeconds ?? MAX_PART_SECONDS)));
  const remoteDir = (options.remoteDir ?? "/data/local/tmp").replace(/\/+$/g, "");
  const createTemp = options.tempFolder ?? (() => mkdtempSync(join(tmpdir(), "ghosthands-take-phone-")));
  const exitWaitMs = options.exitWaitMs ?? 5_000;
  const now = options.now ?? (() => Date.now());

  let running = false;
  let stopping = false;
  let temp: string | undefined;
  let token = "";
  let partNumber = 0;
  let current: RunningPart | undefined;
  let parts: string[] = [];
  let rotation: Promise<void> = Promise.resolve();
  let failure: Error | undefined;

  const finishPart = (part: RunningPart): Promise<void> => {
    if (part.finishPromise !== undefined) return part.finishPromise;
    part.finishPromise = (async () => {
      await part.exited;
      try {
        if (part.error !== undefined) throw part.error;
        try {
          await run(["-s", serial, "pull", part.remote, part.local], 60_000);
          if (existsSync(part.local) && statSync(part.local).size > 0) parts.push(part.local);
          else console.warn("take: screenrecord saved no picture for a part.");
        } catch (error) {
          console.warn(`take: could not pull a screen recording part: ${error instanceof Error ? error.message : String(error)}`);
        }
      } finally {
        await run(["-s", serial, "shell", "rm", "-f", part.remote], 10_000).catch(() => undefined);
        part.finished = true;
        if (current === part) current = undefined;
      }
    })();
    return part.finishPromise;
  };

  const partExited = (part: RunningPart): void => {
    if (stopping || !running || part.finished) return;
    rotation = rotation
      .then(async () => {
        if (stopping || !running || current !== part) return;
        await finishPart(part);
        if (stopping || !running) return;
        await spawnPart();
      })
      .catch((error: unknown) => {
        failure = error instanceof Error ? error : new Error(String(error));
        running = false;
      });
  };

  const spawnPart = async (): Promise<void> => {
    if (temp === undefined) throw new Error("The phone recording has no temporary folder.");
    partNumber += 1;
    const remote = `${remoteDir}/ghosthands-take-${token}-${partNumber}.mp4`;
    const local = join(temp, `part-${partNumber}.mp4`);
    const args = ["-s", serial, "shell", "screenrecord", "--time-limit", String(partLimit), remote];
    let resolveExit: (code: number | null) => void = ignoreExit;
    const exited = new Promise<number | null>((resolve) => {
      resolveExit = resolve;
    });
    let child: AdbProcess;
    try {
      child = spawnRecorder(args);
    } catch (error) {
      throw (error as NodeJS.ErrnoException).code === "ENOENT" ? missingAdb() : error;
    }
    const part: RunningPart = { remote, local, child, exited, error: undefined, finished: false, finishPromise: undefined };
    current = part;
    let resolved = false;
    const settle = (code: number | null, error?: Error): void => {
      if (resolved) return;
      resolved = true;
      if (error !== undefined) part.error = (error as NodeJS.ErrnoException).code === "ENOENT" ? missingAdb() : error;
      resolveExit(code);
      partExited(part);
    };
    child.onExit((code) => settle(code));
    child.onError((error) => settle(-1, error));
  };

  return {
    async start() {
      if (running) throw new Error("The phone recording is already running.");
      running = true;
      stopping = false;
      failure = undefined;
      parts = [];
      partNumber = 0;
      token = `${process.pid}-${now()}-${randomUUID().slice(0, 8)}`;
      temp = createTemp();
      await spawnPart();
    },
    async stop(): Promise<ClipResult | undefined> {
      if (!running && current === undefined) return undefined;
      stopping = true;
      running = false;
      await rotation.catch(() => undefined);
      const part = current;
      if (part !== undefined && !part.finished) {
        await run(["-s", serial, "shell", "pkill", "-INT", "-f", part.remote], 10_000).catch(() => undefined);
        const exited = await waitFor(part.exited, exitWaitMs);
        if (!exited) {
          part.child.kill();
          await waitFor(part.exited, 1_000);
        }
        await finishPart(part).catch((error: unknown) => {
          failure = error instanceof Error ? error : new Error(String(error));
        });
      }
      if (failure !== undefined) {
        if (temp !== undefined) rmSync(temp, { recursive: true, force: true });
        throw failure;
      }
      if (temp === undefined) return undefined;
      if (parts.length === 0) {
        rmSync(temp, { recursive: true, force: true });
        throw new Error("screenrecord saved no file. Check that adb can reach the phone.");
      }
      let finalFile = parts[0];
      if (finalFile === undefined) {
        rmSync(temp, { recursive: true, force: true });
        throw new Error("screenrecord saved no file. Check that adb can reach the phone.");
      }
      if (parts.length > 1) {
        const joined = join(temp, "recording.mp4");
        try {
          await media.concat(parts, joined);
        } catch (error) {
          rmSync(temp, { recursive: true, force: true });
          throw error;
        }
        for (const file of parts) {
          try {
            unlinkSync(file);
          } catch {
            // The parts are only temporary files.
          }
        }
        finalFile = joined;
      }
      const folder = temp;
      try {
        const info = await media.probe(finalFile);
        return {
          file: finalFile,
          seconds: info.seconds,
          idle: info.idle,
          dispose: () => rmSync(folder, { recursive: true, force: true }),
        };
      } catch (error) {
        rmSync(folder, { recursive: true, force: true });
        throw error;
      }
    },
  };
}

export interface CdpEventLike {
  readonly method: string;
  readonly params: Readonly<Record<string, unknown>>;
  readonly sessionId?: string;
}

export interface CdpPageConnection {
  send<T = unknown>(method: string, params?: Readonly<Record<string, unknown>>, sessionId?: string): Promise<T>;
  onEvent(listener: (event: CdpEventLike) => void): () => void;
}

export interface BrowserPageTargetObject {
  readonly cdp: CdpPageConnection;
  readonly sessionId?: string;
  readonly targetId?: string;
}

export type BrowserPageTarget = CdpPageConnection | BrowserPageTargetObject;

export interface BrowserPageOptions {
  readonly quality?: number;
  readonly maxWidth?: number;
  readonly maxHeight?: number;
  readonly media?: MediaTools;
  readonly tempFolder?: () => string;
  readonly now?: () => number;
  readonly firstFrameMs?: number;
  /** How long the last picture stays in the clip after stop() is called. */
  readonly tailMs?: number;
}

export const RECORD_VIEWPORT = { width: 1280, height: 720 } as const;
export const RECORD_TAIL_MS = 800;

interface CapturedFrame {
  readonly file: string;
  readonly timeMs: number;
  readonly arrivalMs: number;
  readonly width: number | undefined;
  readonly height: number | undefined;
}

function jpegDimensions(bytes: Uint8Array): { readonly width: number; readonly height: number } | undefined {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return undefined;
  let at = 2;
  while (at + 8 < bytes.length) {
    if (bytes[at] !== 0xff) {
      at += 1;
      continue;
    }
    const marker = bytes[at + 1];
    if (marker === 0xd8 || marker === 0xd9) {
      at += 2;
      continue;
    }
    const length = ((bytes[at + 2] ?? 0) << 8) | (bytes[at + 3] ?? 0);
    if (length < 2) return undefined;
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2 || marker === 0xc3) {
      const height = ((bytes[at + 5] ?? 0) << 8) | (bytes[at + 6] ?? 0);
      const width = ((bytes[at + 7] ?? 0) << 8) | (bytes[at + 8] ?? 0);
      return width > 0 && height > 0 ? { width, height } : undefined;
    }
    at += 2 + length;
  }
  return undefined;
}

function isConnection(target: BrowserPageTarget): target is CdpPageConnection {
  return "send" in target && "onEvent" in target;
}

/** Records a page of a browser our tests started, through Chrome's `Page.startScreencast`. */
export function browserPage(target: BrowserPageTarget, options: BrowserPageOptions = {}): Source {
  if (!takeEnabled()) return inactiveSource();
  const media = options.media ?? defaultMediaTools;
  const createTemp = options.tempFolder ?? (() => mkdtempSync(join(tmpdir(), "ghosthands-take-browser-")));
  const now = options.now ?? (() => Date.now());
  const firstFrameMs = options.firstFrameMs ?? 2_000;
  const tailMs = options.tailMs ?? RECORD_TAIL_MS;

  let running = false;
  let temp: string | undefined;
  let cdp: CdpPageConnection | undefined;
  let sessionId: string | undefined;
  let attached = false;
  let stopEvents: (() => void) | undefined;
  let frames: CapturedFrame[] = [];
  let startedAt = 0;
  let firstFrameWait: (() => void) | undefined;
  let viewportSet = false;
  let restoreViewport: { readonly width: number; readonly height: number; readonly deviceScaleFactor: number } | undefined;

  const resolveTarget = async (): Promise<void> => {
    let explicitSession: string | undefined;
    let explicitTarget: string | undefined;
    if (isConnection(target)) {
      cdp = target;
    } else {
      cdp = target.cdp;
      explicitSession = target.sessionId;
      explicitTarget = target.targetId;
    }
    const connection = cdp;
    if (explicitSession !== undefined) {
      sessionId = explicitSession;
      return;
    }
    let targetId = explicitTarget;
    if (targetId === undefined) {
      const { targetInfos } = await connection.send<{ readonly targetInfos: readonly { readonly targetId: string; readonly type: string }[] }>(
        "Target.getTargets",
      );
      const page = targetInfos.find((info) => info.type === "page");
      if (page === undefined) throw new Error("browserPage found no page in the browser.");
      targetId = page.targetId;
    }
    const attachedPage = await connection.send<{ readonly sessionId: string }>("Target.attachToTarget", { targetId, flatten: true });
    sessionId = attachedPage.sessionId;
    attached = true;
  };

  const readViewport = async (connection: CdpPageConnection, activeSession: string) => {
    const answer = await connection
      .send<{ readonly result?: { readonly value?: unknown } }>(
        "Runtime.evaluate",
        { expression: "({ width: window.innerWidth, height: window.innerHeight, deviceScaleFactor: window.devicePixelRatio })", returnByValue: true },
        activeSession,
      )
      .catch(() => undefined);
    const value = answer?.result?.value;
    if (typeof value !== "object" || value === null) return undefined;
    const record = value as Readonly<Record<string, unknown>>;
    const width = record["width"];
    const height = record["height"];
    const scale = record["deviceScaleFactor"];
    if (typeof width !== "number" || typeof height !== "number" || typeof scale !== "number") return undefined;
    if (width <= 0 || height <= 0 || scale <= 0) return undefined;
    return { width, height, deviceScaleFactor: scale };
  };

  const stopScreencast = async (): Promise<void> => {
    if (cdp === undefined || sessionId === undefined) return;
    const connection = cdp;
    const activeSession = sessionId;
    await connection.send("Page.stopScreencast", {}, activeSession).catch(() => undefined);
    if (viewportSet) {
      viewportSet = false;
      await connection.send("Emulation.clearDeviceMetricsOverride", {}, activeSession).catch(() => undefined);
      if (restoreViewport !== undefined) {
        const nowViewport = await readViewport(connection, activeSession);
        if (
          nowViewport === undefined ||
          nowViewport.width !== restoreViewport.width ||
          nowViewport.height !== restoreViewport.height ||
          nowViewport.deviceScaleFactor !== restoreViewport.deviceScaleFactor
        ) {
          await connection
            .send(
              "Emulation.setDeviceMetricsOverride",
              {
                width: restoreViewport.width,
                height: restoreViewport.height,
                deviceScaleFactor: restoreViewport.deviceScaleFactor,
                mobile: false,
              },
              activeSession,
            )
            .catch(() => undefined);
        }
      }
    }
    if (attached) await connection.send("Target.detachFromTarget", { sessionId: activeSession }).catch(() => undefined);
  };

  const waitFirstFrame = async (ms: number): Promise<boolean> => {
    if (frames.length > 0) return true;
    let resolveWait: (() => void) | undefined;
    const waiting = new Promise<void>((resolve) => {
      resolveWait = resolve;
      firstFrameWait = resolve;
    });
    const got = await waitFor(waiting, ms);
    if (firstFrameWait === resolveWait) firstFrameWait = undefined;
    return got || frames.length > 0;
  };

  return {
    async start() {
      if (running) throw new Error("The browser recording is already running.");
      running = true;
      frames = [];
      sessionId = undefined;
      attached = false;
      firstFrameWait = undefined;
      viewportSet = false;
      restoreViewport = undefined;
      try {
        await resolveTarget();
        if (cdp === undefined || sessionId === undefined) throw new Error("browserPage found no page to record.");
        temp = createTemp();
        startedAt = now();
        const folder = temp;
        const activeSession = sessionId;
        const connection = cdp;
        restoreViewport = await readViewport(connection, activeSession);
        stopEvents = connection.onEvent((event) => {
          if (event.method !== "Page.screencastFrame") return;
          if (event.sessionId !== activeSession) return;
          const data = event.params["data"];
          const ack = event.params["sessionId"];
          if (typeof ack === "number") {
            void connection.send("Page.screencastFrameAck", { sessionId: ack }, activeSession).catch(() => undefined);
          }
          if (typeof data !== "string" || data === "") return;
          if (temp !== undefined) {
            const file = join(folder, `frame-${String(frames.length).padStart(6, "0")}.jpg`);
            const bytes = Buffer.from(data, "base64");
            try {
              writeFileSync(file, bytes);
            } catch {
              return;
            }
            const size = jpegDimensions(bytes);
            const metadata = event.params["metadata"];
            let raw: number | undefined;
            if (typeof metadata === "object" && metadata !== null) {
              const value = (metadata as Readonly<Record<string, unknown>>)["timestamp"];
              if (typeof value === "number" && Number.isFinite(value)) raw = value;
            }
            const timeMs = raw === undefined ? now() : raw > 1e12 ? raw : raw * 1000;
            frames.push({ file, timeMs, arrivalMs: now(), width: size?.width, height: size?.height });
          }
          firstFrameWait?.();
          firstFrameWait = undefined;
        });
        const setViewport = async (scale: 1 | 2): Promise<void> => {
          await connection.send(
            "Emulation.setDeviceMetricsOverride",
            { width: RECORD_VIEWPORT.width, height: RECORD_VIEWPORT.height, deviceScaleFactor: scale, mobile: false },
            activeSession,
          );
          viewportSet = true;
        };
        const startScreencast = (scale: 1 | 2): Promise<unknown> =>
          connection.send(
            "Page.startScreencast",
            {
              format: "jpeg",
              quality: options.quality ?? 70,
              ...(options.maxWidth === undefined ? (scale === 2 ? { maxWidth: RECORD_VIEWPORT.width * 2 } : {}) : { maxWidth: options.maxWidth }),
              ...(options.maxHeight === undefined ? (scale === 2 ? { maxHeight: RECORD_VIEWPORT.height * 2 } : {}) : { maxHeight: options.maxHeight }),
            },
            activeSession,
          );
        await connection.send("Page.enable", {}, activeSession);
        let scale: 1 | 2 = 2;
        try {
          await setViewport(2);
        } catch {
          scale = 1;
          await setViewport(1);
        }
        await startScreencast(scale);
        let gotFrame = await waitFirstFrame(firstFrameMs);
        const firstFrame = frames[0];
        const scaleTwoWorks =
          gotFrame &&
          (firstFrame === undefined ||
            firstFrame.width === undefined ||
            firstFrame.height === undefined ||
            firstFrame.width > RECORD_VIEWPORT.width ||
            firstFrame.height > RECORD_VIEWPORT.height);
        if (scale === 2 && !scaleTwoWorks) {
          await connection.send("Page.stopScreencast", {}, activeSession).catch(() => undefined);
          for (const frame of frames) {
            try {
              rmSync(frame.file, { force: true });
            } catch {
              // The frames are only temporary files.
            }
          }
          frames = [];
          await setViewport(1);
          await startScreencast(1);
          gotFrame = await waitFirstFrame(firstFrameMs);
        }
        void gotFrame;
      } catch (error) {
        stopEvents?.();
        await stopScreencast();
        if (temp !== undefined) rmSync(temp, { recursive: true, force: true });
        temp = undefined;
        running = false;
        throw error;
      }
    },
    async stop(): Promise<ClipResult | undefined> {
      if (!running) return undefined;
      running = false;
      if (tailMs > 0) await new Promise((resolve) => void setTimeout(resolve, tailMs));
      stopEvents?.();
      stopEvents = undefined;
      await stopScreencast();
      if (temp === undefined) return undefined;
      const folder = temp;
      if (frames.length === 0) {
        rmSync(folder, { recursive: true, force: true });
        console.warn("take: browserPage captured no frames.");
        return undefined;
      }
      const first = frames[0];
      if (first === undefined) {
        rmSync(folder, { recursive: true, force: true });
        return undefined;
      }
      const offsetsMs: number[] = [0];
      const useMetadata =
        frames.every((frame) => Number.isFinite(frame.timeMs)) &&
        frames.every((frame, index) => index === 0 || frame.timeMs >= (frames[index - 1]?.timeMs ?? frame.timeMs));
      for (let index = 1; index < frames.length; index += 1) {
        const previous = frames[index - 1];
        const frame = frames[index];
        if (previous === undefined || frame === undefined) continue;
        const fromMetadata = frame.timeMs - previous.timeMs;
        const fromArrival = frame.arrivalMs - previous.arrivalMs;
        const delta = useMetadata && fromMetadata > 0 ? fromMetadata : fromArrival > 0 ? fromArrival : 33;
        offsetsMs.push((offsetsMs[index - 1] ?? 0) + delta);
      }
      const elapsedMs = Math.max(0, now() - startedAt);
      const lastOffset = offsetsMs.at(-1) ?? 0;
      let lastDurationMs = 100;
      if (useMetadata && first.timeMs > 1e9) lastDurationMs = Math.max(50, now() - (frames.at(-1)?.timeMs ?? now()));
      else if (elapsedMs > lastOffset) lastDurationMs = Math.max(50, elapsedMs - lastOffset);
      else if (offsetsMs.length >= 2) lastDurationMs = Math.max(50, lastOffset - (offsetsMs.at(-2) ?? 0));
      const timings: FrameTiming[] = frames.map((frame, index) => {
        const offset = offsetsMs[index] ?? 0;
        const next = offsetsMs[index + 1];
        const seconds = next === undefined ? lastDurationMs / 1000 : Math.max(0.001, (next - offset) / 1000);
        return { file: frame.file, seconds };
      });
      const output = join(folder, "page.mp4");
      try {
        await media.encodeFrames(timings, output);
        const info = await media.probe(output);
        return {
          file: output,
          seconds: info.seconds,
          idle: info.idle,
          dispose: () => rmSync(folder, { recursive: true, force: true }),
        };
      } catch (error) {
        rmSync(folder, { recursive: true, force: true });
        throw error;
      }
    },
  };
}

export interface FfmpegProcess {
  onSpawn(listener: () => void): void;
  onExit(listener: (code: number | null) => void): void;
  onError(listener: (error: Error) => void): void;
  onStderr(listener: (text: string) => void): void;
  writeInput(text: string): void;
  kill(): boolean;
}

export type FfmpegSpawner = (args: readonly string[]) => FfmpegProcess;

function wrapFfmpegProcess(child: ChildProcess): FfmpegProcess {
  let spawned = false;
  let exitCode: number | null | undefined;
  let failure: Error | undefined;
  let stderrText = "";
  const spawnListeners: (() => void)[] = [];
  const exitListeners: ((code: number | null) => void)[] = [];
  const errorListeners: ((error: Error) => void)[] = [];
  const stderrListeners: ((text: string) => void)[] = [];
  child.once("spawn", () => {
    spawned = true;
    for (const listener of spawnListeners) listener();
  });
  child.once("exit", (code) => {
    exitCode = code;
    for (const listener of exitListeners) listener(code);
  });
  child.once("error", (error) => {
    failure = error;
    for (const listener of errorListeners) listener(error);
  });
  child.stderr?.on("data", (chunk: Buffer) => {
    const text = chunk.toString("utf8");
    if (stderrText.length < 200_000) stderrText += text;
    for (const listener of stderrListeners) listener(text);
  });
  return {
    onSpawn: (listener) => {
      if (spawned) listener();
      else spawnListeners.push(listener);
    },
    onExit: (listener) => {
      if (exitCode !== undefined) listener(exitCode);
      else exitListeners.push(listener);
    },
    onError: (listener) => {
      if (failure !== undefined) listener(failure);
      else errorListeners.push(listener);
    },
    onStderr: (listener) => {
      if (stderrText !== "") listener(stderrText);
      else stderrListeners.push(listener);
    },
    writeInput: (text) => {
      child.stdin?.write(text);
    },
    kill: () => child.kill(),
  };
}

function spawnFfmpeg(args: readonly string[]): FfmpegProcess {
  return wrapFfmpegProcess(spawn("ffmpeg", [...args], { stdio: ["pipe", "ignore", "pipe"], windowsHide: true }));
}

export interface WindowOptions {
  readonly spawnFfmpeg?: FfmpegSpawner;
  readonly media?: MediaTools;
  readonly tempFolder?: () => string;
  readonly exitWaitMs?: number;
  readonly platform?: NodeJS.Platform;
}

/**
 * Records one window by its exact title with ffmpeg's gdigrab. There is deliberately no way
 * to record the whole desktop: pass the title of a window the test opened itself.
 */
export function windowRecording(title: string, options: WindowOptions = {}): Source {
  const clean = typeof title === "string" ? title : "";
  if (clean.trim() === "" || /[\0\r\n]/.test(clean)) {
    throw new Error("window() needs the exact title of one window that the test opened itself.");
  }
  if (clean.trim().toLowerCase() === "desktop") {
    throw new Error("Recording the whole desktop is not possible. Pass the exact title of one window that the test opened itself.");
  }
  if (!takeEnabled()) return inactiveSource();
  const media = options.media ?? defaultMediaTools;
  const spawner = options.spawnFfmpeg ?? spawnFfmpeg;
  const createTemp = options.tempFolder ?? (() => mkdtempSync(join(tmpdir(), "ghosthands-take-window-")));
  const exitWaitMs = options.exitWaitMs ?? 5_000;
  const platform = options.platform ?? process.platform;

  let running = false;
  let temp: string | undefined;
  let ffmpegProcess: FfmpegProcess | undefined;
  let exitPromise: Promise<number | null> | undefined;
  let stderr = "";

  return {
    async start() {
      if (running) throw new Error("The window recording is already running.");
      if (platform !== "win32") {
        throw new Error("window() records a window with ffmpeg gdigrab, which only works on Windows.");
      }
      running = true;
      temp = createTemp();
      const output = join(temp, "window.mp4");
      const args = [
        "-hide_banner",
        "-loglevel",
        "info",
        "-y",
        "-f",
        "gdigrab",
        "-framerate",
        "30",
        "-i",
        `title=${clean}`,
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "23",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        output,
      ];
      const proc = spawner(args);
      ffmpegProcess = proc;
      proc.onStderr((text) => {
        if (stderr.length < 200_000) stderr += text;
      });
      let resolveExit: (code: number | null) => void = ignoreExit;
      exitPromise = new Promise<number | null>((resolve) => {
        resolveExit = resolve;
      });
      proc.onExit((code) => resolveExit(code));
      try {
        await new Promise<void>((resolve, reject) => {
          proc.onSpawn(() => resolve());
          proc.onError((error) => reject((error as NodeJS.ErrnoException).code === "ENOENT" ? new Error("ffmpeg was not found. Install ffmpeg and put it on PATH.") : error));
        });
      } catch (error) {
        if (temp !== undefined) rmSync(temp, { recursive: true, force: true });
        temp = undefined;
        running = false;
        throw error;
      }
    },
    async stop(): Promise<ClipResult | undefined> {
      if (!running) return undefined;
      running = false;
      const proc = ffmpegProcess;
      const folder = temp;
      if (proc === undefined || folder === undefined || exitPromise === undefined) return undefined;
      proc.writeInput("q\n");
      const exited = await waitFor(exitPromise, exitWaitMs);
      if (!exited) {
        proc.kill();
        await waitFor(exitPromise, 1_000);
      }
      const code = await Promise.race([exitPromise, Promise.resolve(-1)]);
      const output = join(folder, "window.mp4");
      if (code !== 0) {
        rmSync(folder, { recursive: true, force: true });
        throw new Error(`ffmpeg could not record the window: ${stderr.trim() || "it ended with an error"}`);
      }
      if (!existsSync(output) || statSync(output).size === 0) {
        rmSync(folder, { recursive: true, force: true });
        throw new Error("ffmpeg left no window recording.");
      }
      try {
        const info = await media.probe(output);
        return {
          file: output,
          seconds: info.seconds,
          idle: info.idle,
          dispose: () => rmSync(folder, { recursive: true, force: true }),
        };
      } catch (error) {
        rmSync(folder, { recursive: true, force: true });
        throw error;
      }
    },
  };
}

export interface VideoFileOptions {
  readonly media?: MediaTools;
}

/** An existing recording, such as a camera MP4. Never changes or deletes the file. */
export function videoFile(path: string, options: VideoFileOptions = {}): Source {
  if (typeof path !== "string" || path.trim() === "") {
    throw new Error("videoFile needs the path of an existing recording.");
  }
  if (!takeEnabled()) return inactiveSource();
  const media = options.media ?? defaultMediaTools;
  let running = false;
  return {
    async start() {
      if (!existsSync(path) || !statSync(path).isFile()) {
        throw new Error(`videoFile: no file at ${path}`);
      }
      running = true;
    },
    async stop(): Promise<ClipResult | undefined> {
      if (!running) return undefined;
      running = false;
      const info = await media.probe(path);
      return { file: path, seconds: info.seconds, idle: info.idle };
    },
  };
}
