import { spawn } from "node:child_process";
import type { Readable, Writable } from "node:stream";

/**
 * Framing for the future native Windows camera helper (docs/camera-helper.md).
 *
 * Both directions use UTF-8 JSON control lines ending in "\n" and raw NV12 frames
 * written as a 4-byte big-endian length followed by the frame bytes. JSON objects
 * start with "{" (0x7b), and frames are capped well below a first byte of 0x7b, so
 * one stream can carry both.
 */

export const MAX_FRAME_BYTES = 64 * 1024 * 1024;

export interface HelperFormat {
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly pixelFormat?: "nv12" | "h264" | undefined;
}

export interface HelperControlMessage {
  readonly type: string;
  readonly [key: string]: unknown;
}

export type HelperOutput =
  | { readonly kind: "control"; readonly message: HelperControlMessage }
  | { readonly kind: "frame"; readonly data: Uint8Array };

export type HelperControlListener = (message: HelperControlMessage) => void;

/** Bytes in one NV12 frame: a full-size Y plane then half-size interleaved U/V samples. */
export function nv12FrameBytes(width: number, height: number): number {
  return Math.floor((width * height * 3) / 2);
}

export function encodeControlLine(message: Readonly<Record<string, unknown>>): Buffer {
  return Buffer.from(`${JSON.stringify(message)}\n`, "utf8");
}

export function encodeFrame(frame: Uint8Array): Buffer {
  if (frame.length === 0) throw new Error("A helper frame cannot be empty.");
  if (frame.length > MAX_FRAME_BYTES) {
    throw new Error(`A helper frame is ${frame.length} bytes, more than the ${MAX_FRAME_BYTES} byte limit.`);
  }
  const out = Buffer.allocUnsafe(4 + frame.length);
  out.writeUInt32BE(frame.length, 0);
  out.set(frame, 4);
  return out;
}

function isControlMessage(value: unknown): value is HelperControlMessage {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    "type" in value &&
    typeof value.type === "string"
  );
}

/** Incrementally parses stdout from the helper: JSON lines and length-prefixed frames. */
export class HelperOutputParser {
  private buffer: Buffer = Buffer.alloc(0);

  feed(chunk: Uint8Array): HelperOutput[] {
    this.buffer = this.buffer.length === 0 ? Buffer.from(chunk) : Buffer.concat([this.buffer, chunk]);
    const out: HelperOutput[] = [];
    for (;;) {
      let skip = 0;
      while (skip < this.buffer.length && (this.buffer[skip] === 0x0a || this.buffer[skip] === 0x0d)) skip++;
      if (skip > 0) this.buffer = this.buffer.subarray(skip);
      if (this.buffer.length === 0) return out;

      if (this.buffer[0] === 0x7b) {
        const newline = this.buffer.indexOf(0x0a);
        if (newline === -1) return out;
        const line = this.buffer.subarray(0, newline).toString("utf8").trim();
        this.buffer = this.buffer.subarray(newline + 1);
        if (line === "") continue;
        let parsed: unknown;
        try {
          parsed = JSON.parse(line);
        } catch {
          throw new Error("The camera helper sent an invalid JSON control line.");
        }
        if (!isControlMessage(parsed)) {
          throw new Error("The camera helper sent a control line without a type.");
        }
        out.push({ kind: "control", message: parsed });
        continue;
      }

      if (this.buffer.length < 4) return out;
      const length = this.buffer.readUInt32BE(0);
      if (length === 0 || length > MAX_FRAME_BYTES) {
        throw new Error(`The camera helper sent an invalid frame length: ${length}.`);
      }
      if (this.buffer.length < 4 + length) return out;
      const data = new Uint8Array(this.buffer.subarray(4, 4 + length));
      this.buffer = this.buffer.subarray(4 + length);
      out.push({ kind: "frame", data });
    }
  }
}

/** The part of a child process the helper client needs. Tests pass fakes. */
export interface HelperProcess {
  readonly stdin: Writable | null;
  readonly stdout: Readable | null;
  readonly stderr?: Readable | null;
  once(event: "exit", listener: (code: number | null) => void): unknown;
  once(event: "error", listener: (error: Error) => void): unknown;
  kill(): boolean;
}

/** Starts the helper with an argument array (never a shell string). */
export function spawnHelper(command: string, args: readonly string[] = []): HelperProcess {
  return spawn(command, [...args], { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
}

interface Waiter {
  readonly resolve: () => void;
  readonly reject: (error: Error) => void;
  readonly timer: ReturnType<typeof setTimeout>;
}

export class HelperClient {
  private readonly parser = new HelperOutputParser();
  private readonly listeners = new Set<HelperControlListener>();
  private startWaiter: Waiter | undefined;
  private stopWaiter: Waiter | undefined;
  private format: HelperFormat | undefined;
  private started = false;
  private exited = false;
  private exitCode: number | null | undefined = undefined;

  constructor(
    private readonly child: HelperProcess,
    private readonly timeoutMs = 5_000,
  ) {
    if (child.stdout === null) throw new Error("The camera helper has no stdout.");
    if (child.stdin === null) throw new Error("The camera helper has no stdin.");
    child.stdout.on("data", (chunk: Buffer) => this.onData(chunk));
    child.once("exit", (code) => {
      this.exited = true;
      this.exitCode = code;
      const message = `The camera helper exited${code === null ? "" : ` with code ${code}`}.`;
      this.rejectWaiters(new Error(message));
    });
    child.once("error", (error) => {
      this.exited = true;
      this.rejectWaiters(new Error(`The camera helper couldn't start: ${error.message}`, { cause: error }));
    });
  }

  /** Sends the start control message and waits for the helper's "started" answer. */
  start(format: HelperFormat): Promise<void> {
    if (this.started) return Promise.reject(new Error("The camera helper is already started."));
    if (this.exited) return Promise.reject(new Error("The camera helper has stopped."));
    const stdin = this.child.stdin;
    if (stdin === null) return Promise.reject(new Error("The camera helper has no stdin."));
    this.format = format;
    return new Promise<void>((resolve, reject) => {
      const waiter = this.makeWaiter(resolve, reject);
      this.startWaiter = waiter;
      stdin.write(
        encodeControlLine({
          type: "start",
          width: format.width,
          height: format.height,
          fps: format.fps,
          pixelFormat: format.pixelFormat ?? "nv12",
        }),
      );
    });
  }

  /** Sends one raw NV12 or encoded H.264 picture as a length-prefixed binary message. */
  pushFrame(frame: Uint8Array | { readonly data: Uint8Array }): void {
    if (!this.started) throw new Error("Start the camera helper before sending frames.");
    const stdin = this.child.stdin;
    if (stdin === null) throw new Error("The camera helper has no stdin.");
    const data = frame instanceof Uint8Array ? frame : frame.data;
    stdin.write(encodeFrame(data));
  }

  /** Sends stop, waits briefly for "stopped", then closes the helper process. */
  async stop(): Promise<void> {
    if (this.exited) return;
    const stdin = this.child.stdin;
    if (!this.started || stdin === null) {
      this.child.kill();
      return;
    }
    await new Promise<void>((resolve) => {
      const waiter = this.makeWaiter(
        () => resolve(),
        () => resolve(),
      );
      this.stopWaiter = waiter;
      stdin.write(encodeControlLine({ type: "stop" }));
    });
    this.started = false;
    if (!this.exited) this.child.kill();
  }

  onControl(listener: HelperControlListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** The format the helper was started with, after start() succeeds. */
  currentFormat(): HelperFormat | undefined {
    return this.format;
  }

  private onData(chunk: Buffer): void {
    let outputs: HelperOutput[];
    try {
      outputs = this.parser.feed(chunk);
    } catch (error) {
      const failure = error instanceof Error ? error : new Error(String(error));
      this.rejectWaiters(failure);
      for (const listener of this.listeners) listener({ type: "error", message: failure.message });
      return;
    }
    for (const output of outputs) {
      if (output.kind === "frame") {
        for (const listener of this.listeners) listener({ type: "frame", length: output.data.length });
        continue;
      }
      this.handleControl(output.message);
    }
  }

  private handleControl(message: HelperControlMessage): void {
    switch (message.type) {
      case "started": {
        this.started = true;
        const waiter = this.startWaiter;
        this.startWaiter = undefined;
        if (waiter !== undefined) {
          clearTimeout(waiter.timer);
          waiter.resolve();
        }
        break;
      }
      case "stopped": {
        const waiter = this.stopWaiter;
        this.stopWaiter = undefined;
        if (waiter !== undefined) {
          clearTimeout(waiter.timer);
          waiter.resolve();
        }
        break;
      }
      case "error": {
        const error = new Error(
          typeof message.message === "string" && message.message !== "" ? message.message : "The camera helper reported an error.",
        );
        if (this.startWaiter !== undefined) {
          const waiter = this.startWaiter;
          this.startWaiter = undefined;
          clearTimeout(waiter.timer);
          waiter.reject(error);
        }
        if (this.stopWaiter !== undefined) {
          const waiter = this.stopWaiter;
          this.stopWaiter = undefined;
          clearTimeout(waiter.timer);
          waiter.reject(error);
        }
        break;
      }
      default:
        break;
    }
    for (const listener of this.listeners) listener(message);
  }

  private makeWaiter(resolve: () => void, reject: (error: Error) => void): Waiter {
    const waiter: Waiter = {
      resolve: () => {
        resolve();
      },
      reject: (error) => {
        reject(error);
      },
      timer: setTimeout(() => {
        if (this.startWaiter === waiter) this.startWaiter = undefined;
        if (this.stopWaiter === waiter) this.stopWaiter = undefined;
        waiter.reject(new Error(`The camera helper did not answer within ${this.timeoutMs} ms.`));
      }, this.timeoutMs),
    };
    return waiter;
  }

  private rejectWaiters(error: Error): void {
    const start = this.startWaiter;
    this.startWaiter = undefined;
    if (start !== undefined) {
      clearTimeout(start.timer);
      start.reject(error);
    }
    const stop = this.stopWaiter;
    this.stopWaiter = undefined;
    if (stop !== undefined) {
      clearTimeout(stop.timer);
      stop.reject(error);
    }
  }

  /** Last exit code, if the helper exited. */
  exitStatus(): number | null | undefined {
    return this.exitCode;
  }
}
