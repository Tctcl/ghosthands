import { randomInt } from "node:crypto";
import type { Duplex, Readable } from "node:stream";
import type { PhoneSpeakerState } from "../../shared/audio.js";
import type { AdbProcess, AdbRunner, AdbSpawner } from "../adb.js";
import type { ForwardTracker } from "../forwards.js";
import { parseForwardPort } from "../scrcpy/server.js";

/** The pushed dex path on the phone, matching native/phone-audio/README.md. */
export const DEVICE_PHONE_AUDIO_DEX_PATH = "/data/local/tmp/ghosthands-phone-audio.dex";
export const PHONE_AUDIO_CLASS = "com.ghosthands.audio.PhoneAudioServer";
export const PHONE_AUDIO_HELPER_NOT_BUILT = "Phone speaker needs the helper built: run pnpm build:phone-audio";

export interface CaptureProcess {
  readonly stdout: Readable | null;
  readonly stderr?: Readable | null;
  once(event: "exit", listener: (code: number | null) => void): unknown;
  once(event: "error", listener: (error: Error) => void): unknown;
  kill(): boolean;
}

export type CaptureResolution =
  | { readonly ok: true; readonly spawn: () => CaptureProcess }
  | { readonly ok: false; readonly error: string };

export interface PhoneSpeakerServiceDeps {
  readonly runAdb: AdbRunner;
  readonly spawnAdb: AdbSpawner;
  readonly connect: (port: number) => Duplex;
  readonly forwards?: ForwardTracker;
  readonly exists: (path: string) => boolean;
  readonly dexPath: string | undefined;
  readonly resolveCapture: () => Promise<CaptureResolution>;
  readonly log?: (line: string) => void;
  readonly onState?: (state: PhoneSpeakerState) => void;
  readonly readyTimeoutMs?: number;
}

/** The shell command that starts PhoneAudioServer through adb, like scrcpy-server. */
export function phoneAudioShellArgs(socketName: string): readonly string[] {
  return [
    "shell",
    `CLASSPATH=${DEVICE_PHONE_AUDIO_DEX_PATH}`,
    "app_process",
    "/",
    PHONE_AUDIO_CLASS,
    socketName,
  ];
}

/** One Phone speaker session: PC output captured and streamed to AudioTrack on the phone. */
export class PhoneSpeakerService {
  private server: AdbProcess | undefined;
  private capture: CaptureProcess | undefined;
  private socket: Duplex | undefined;
  private serial: string | undefined;
  private startedBy: string | undefined;
  private port: number | undefined;
  private running = false;
  private starting = false;
  private stopping = false;

  constructor(private readonly deps: PhoneSpeakerServiceDeps) {}

  state(): PhoneSpeakerState {
    return {
      running: this.running,
      ...(this.serial === undefined ? {} : { serial: this.serial }),
      ...(this.startedBy === undefined ? {} : { startedBy: this.startedBy }),
    };
  }

  async start(serial: string, startedBy?: string): Promise<PhoneSpeakerState> {
    if (this.running || this.starting || this.server !== undefined) {
      throw new Error(`Phone speaker is already running on ${this.serial ?? "a phone"}. Stop it first.`);
    }
    const dexPath = this.deps.dexPath;
    if (dexPath === undefined || dexPath.trim() === "" || !this.deps.exists(dexPath)) {
      throw new Error(PHONE_AUDIO_HELPER_NOT_BUILT);
    }
    const capture = await this.deps.resolveCapture();
    if (!capture.ok) throw new Error(capture.error);
    this.starting = true;
    this.stopping = false;
    try {
      await this.startSession(serial, startedBy, dexPath, capture.spawn);
    } catch (error) {
      await this.cleanup();
      this.starting = false;
      throw error;
    }
    this.starting = false;
    this.running = true;
    this.emitState();
    return this.state();
  }

  async stop(): Promise<PhoneSpeakerState> {
    if (!this.running && this.server === undefined && this.socket === undefined && this.capture === undefined) {
      return this.state();
    }
    this.stopping = true;
    const wait = this.cleanup();
    await wait;
    this.stopping = false;
    return this.state();
  }

  stopAll(): void {
    void this.stop();
  }

  private async startSession(
    serial: string,
    startedBy: string | undefined,
    dexPath: string,
    spawnCapture: () => CaptureProcess,
  ): Promise<void> {
    await this.deps.runAdb(["-s", serial, "push", dexPath, DEVICE_PHONE_AUDIO_DEX_PATH], { timeoutMs: 30_000 });
    const scid = randomInt(0, 0x7fffffff);
    const socketName = `ghosthands_audio_${scid.toString(16).padStart(8, "0")}`;
    const forward = await this.deps.runAdb([
      "-s",
      serial,
      "forward",
      "tcp:0",
      `localabstract:${socketName}`,
    ]);
    this.port = parseForwardPort(forward.toString("utf8"));
    this.serial = serial;
    this.startedBy = startedBy;
    this.deps.forwards?.add(serial, this.port);

    const server = this.deps.spawnAdb(["-s", serial, ...phoneAudioShellArgs(socketName)]);
    this.server = server;
    let lastLine = "";
    let readySettled = false;
    let resolveReady: (() => void) | undefined;
    let rejectReady: ((error: Error) => void) | undefined;
    const ready = new Promise<void>((resolve, reject) => {
      resolveReady = resolve;
      rejectReady = reject;
    });
    const settleReady = (error?: Error): void => {
      if (readySettled) return;
      readySettled = true;
      if (error !== undefined) rejectReady?.(error);
      else resolveReady?.();
    };
    const onLine = (chunk: Buffer | string): void => {
      for (const line of chunk.toString().split(/\r?\n/)) {
        const trimmed = line.trim();
        if (trimmed === "") continue;
        lastLine = trimmed;
        this.deps.log?.(`[phone audio ${serial}] ${trimmed}`);
        if (trimmed.includes("Ghosthands phone audio listening")) {
          settleReady();
        } else if (trimmed.includes("Ghosthands phone audio failed")) {
          settleReady(new Error(trimmed));
        }
      }
    };
    server.stdout?.on("data", onLine);
    server.stderr?.on("data", onLine);
    server.once("error", (error) => {
      settleReady(new Error(`The phone audio helper could not start: ${error.message}`));
      if (!this.stopping && !this.starting && this.server === server) {
        this.fail(`The phone audio helper stopped: ${error.message}`);
      }
    });
    server.once("exit", (code) => {
      const detail = lastLine === "" ? "" : ` ${lastLine}`;
      const message = `The phone audio helper stopped${code === null ? "" : ` with code ${code}`}.${detail}`;
      settleReady(new Error(message));
      if (!this.stopping && !this.starting && this.server === server) this.fail(message);
    });

    const timeoutMs = this.deps.readyTimeoutMs ?? 10_000;
    await withTimeout(
      ready,
      timeoutMs,
      "The phone audio helper did not become ready. Check that the phone is unlocked and allows USB debugging.",
    );
    if (this.stopping) throw new Error("Phone speaker was stopped while starting.");

    const port = this.port;
    if (port === undefined) throw new Error("The phone audio forward port is missing.");
    const socket = this.deps.connect(port);
    this.socket = socket;
    socket.on("error", () => undefined);
    socket.once("close", () => {
      if (!this.stopping && this.socket === socket) {
        this.fail("The connection to the phone audio helper closed.");
      }
    });

    const capture = spawnCapture();
    this.capture = capture;
    if (capture.stdout === null) {
      throw new Error("The PC audio capture has no output stream.");
    }
    capture.stdout.on("data", (chunk: Buffer) => {
      if (socket.destroyed) return;
      try {
        socket.write(chunk);
      } catch (error) {
        this.deps.log?.(`Phone speaker could not send audio: ${error instanceof Error ? error.message : String(error)}`);
      }
    });
    capture.stderr?.on("data", (chunk: Buffer | string) => {
      const line = chunk.toString().trimEnd();
      if (line !== "") this.deps.log?.(`[phone speaker capture] ${line}`);
    });
    capture.once("error", (error) => {
      if (!this.stopping && this.capture === capture) {
        this.fail(`The PC audio capture failed: ${error.message}`);
      }
    });
    capture.once("exit", (code) => {
      if (!this.stopping && this.capture === capture) {
        this.fail(`The PC audio capture stopped${code === null ? "" : ` with code ${code}`}.`);
      }
    });
  }

  private fail(message: string): void {
    if (this.stopping) return;
    this.deps.log?.(message);
    void this.cleanup();
  }

  private async cleanup(): Promise<void> {
    const capture = this.capture;
    const socket = this.socket;
    const server = this.server;
    const port = this.port;
    const serial = this.serial;
    this.capture = undefined;
    this.socket = undefined;
    this.server = undefined;
    this.port = undefined;
    this.serial = undefined;
    this.startedBy = undefined;
    this.running = false;
    try {
      capture?.kill();
    } catch {
      // The capture may already have exited.
    }
    try {
      socket?.destroy();
    } catch {
      // The socket may already be closed.
    }
    try {
      server?.kill();
    } catch {
      // The adb shell process may already have exited.
    }
    if (port !== undefined && serial !== undefined) {
      this.deps.forwards?.remove(serial, port);
      try {
        await this.deps.runAdb(["-s", serial, "forward", "--remove", `tcp:${port}`]).catch(() => undefined);
      } catch {
        // Cleanup is best effort; the forward store also clears leftovers on next start.
      }
    }
    this.emitState();
  }

  private emitState(): void {
    this.deps.onState?.(this.state());
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error(message));
    }, ms);
    promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}
