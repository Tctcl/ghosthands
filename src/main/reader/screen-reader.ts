import type { Readable, Writable } from "node:stream";
import type { Size } from "../../shared/geometry.js";
import type { AdbRunner } from "../adb.js";

export const DEVICE_SCREEN_READER_DEX_PATH = "/data/local/tmp/ghosthands-screen-reader.dex";
const SCREEN_READER_CLASS = "com.ghosthands.reader.ScreenReaderServer";
/** Stops by itself when nobody reads, so other test tools on the phone can read the screen again. */
const IDLE_MS = 45_000;
const READY_TIMEOUT_MS = 8_000;
const ANSWER_TIMEOUT_MS = 6_000;
/** After failing to start, this phone uses the slow way for a while instead of trying on every read. */
const RETRY_AFTER_MS = 60_000;
const MAX_ANSWER_CHARS = 16 * 1024 * 1024;

export interface ReaderProcess {
  readonly stdin: Writable | null;
  readonly stdout: Readable | null;
  once(event: "exit", listener: (code: number | null) => void): unknown;
  once(event: "error", listener: (error: Error) => void): unknown;
  kill(): boolean;
}

/** One read of the screen's elements. */
export interface ScreenRead {
  readonly xml: string;
  /** The size of the screen in its current rotation. */
  readonly size: Size | undefined;
  /** Counts everything that changed on the phone's screen since the reader started. */
  readonly events: number;
}

/** Waits for something newer than `after` (up to firstMs), then for quietMs without a change. */
export interface SettleOptions {
  readonly after: number;
  readonly firstMs: number;
  readonly quietMs: number;
  readonly maxMs: number;
}

export interface ScreenReaderDeps {
  readonly runAdb: AdbRunner;
  readonly spawnAdb: (args: readonly string[]) => ReaderProcess;
  readonly dexPath: string;
  readonly exists: (path: string) => boolean;
  readonly log?: (line: string) => void;
  readonly now?: () => number;
  readonly idleMs?: number;
}

/** Parses one answer of the helper: a header, the elements, and an end line. */
export function parseReaderAnswer(answer: string): ScreenRead | undefined {
  const header = /^GH screen (\d+) (\d+) (\d+)\r?$/m.exec(answer);
  const start = answer.indexOf("<hierarchy>");
  const end = answer.lastIndexOf("</hierarchy>");
  if (header === null || start === -1 || end < start) return undefined;
  const width = Number(header[1]);
  const height = Number(header[2]);
  return {
    xml: answer.slice(start, end + "</hierarchy>".length),
    size: width > 0 && height > 0 ? { width, height } : undefined,
    events: Number(header[3]),
  };
}

/** One running helper on one phone. Requests run one after another. */
class ReaderSession {
  private buffer = "";
  private waiting: { done: RegExp; resolve: (text: string) => void; reject: (error: Error) => void } | undefined;
  private queue: Promise<unknown> = Promise.resolve();
  private idle: ReturnType<typeof setTimeout> | undefined;
  closed = false;

  constructor(
    private readonly process: ReaderProcess,
    private readonly idleMs: number,
    private readonly onClose: () => void,
  ) {
    process.stdout?.setEncoding("utf8");
    process.stdout?.on("data", (chunk: string) => this.receive(chunk));
    // Writing to a helper that just died must not end the app.
    process.stdin?.on("error", () => this.close("The screen reader closed its input."));
    process.once("error", (error) => this.close(error.message));
    process.once("exit", () => this.close("The screen reader stopped."));
  }

  ready(): Promise<string> {
    return this.answer(/^GH ready\r?$/m, READY_TIMEOUT_MS);
  }

  request(command: string, extraMs: number): Promise<ScreenRead> {
    const run = async (): Promise<ScreenRead> => {
      if (this.closed) throw new Error("The screen reader stopped.");
      clearTimeout(this.idle);
      const answer = this.answer(/^GH end\r?$/m, ANSWER_TIMEOUT_MS + extraMs);
      this.process.stdin?.write(`${command}\n`);
      const read = parseReaderAnswer(await answer);
      if (read === undefined) throw new Error("The screen reader sent something unreadable.");
      this.idle = setTimeout(() => this.close("Not needed any more."), this.idleMs);
      this.idle.unref?.();
      return read;
    };
    const result = this.queue.then(run, run);
    this.queue = result.catch(() => undefined);
    return result;
  }

  close(reason: string): void {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.idle);
    this.waiting?.reject(new Error(reason));
    this.waiting = undefined;
    try {
      this.process.stdin?.end();
      this.process.kill();
    } catch {
      // It may already have exited.
    }
    this.onClose();
  }

  private answer(done: RegExp, timeoutMs: number): Promise<string> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.close("The screen reader didn't answer in time."), timeoutMs);
      this.waiting = {
        done,
        resolve: (text) => {
          clearTimeout(timer);
          resolve(text);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      };
      this.check();
    });
  }

  private receive(chunk: string): void {
    this.buffer += chunk;
    if (this.buffer.length > MAX_ANSWER_CHARS) this.close("The screen reader sent too much.");
    else this.check();
  }

  private check(): void {
    const waiting = this.waiting;
    if (waiting === undefined) return;
    // The end line is short, so only the tail needs checking while a big answer streams in.
    const tail = this.buffer.slice(-64);
    if (waiting.done.test(tail) || waiting.done.test(this.buffer.slice(0, 256))) {
      const text = this.buffer;
      this.buffer = "";
      this.waiting = undefined;
      waiting.resolve(text);
    } else if (/^GH failed /m.test(this.buffer.slice(-512))) {
      this.close(this.buffer.slice(-512).trim());
    }
  }
}

/** Reads screens through a small helper that keeps running on each phone while it is needed. */
export class ScreenReader {
  private readonly sessions = new Map<string, Promise<ReaderSession>>();
  private readonly failedAt = new Map<string, number>();
  private readonly now: () => number;

  constructor(private readonly deps: ScreenReaderDeps) {
    this.now = deps.now ?? Date.now;
  }

  /** The elements on one of the phone's displays (0 is its own), or undefined when it needs the slower way. */
  async read(serial: string, settle?: SettleOptions, androidDisplay = 0): Promise<ScreenRead | undefined> {
    const failed = this.failedAt.get(serial);
    if (failed !== undefined && this.now() - failed < RETRY_AFTER_MS) return undefined;
    if (!this.deps.exists(this.deps.dexPath)) return undefined;
    // A helper that stopped since the last read gets one fresh start.
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const session = await this.session(serial);
        const command =
          settle === undefined
            ? `look ${androidDisplay}`
            : `settle ${settle.after} ${Math.round(settle.firstMs)} ${Math.round(settle.quietMs)} ${Math.round(settle.maxMs)} ${androidDisplay}`;
        const read = await session.request(command, settle === undefined ? 0 : settle.maxMs + settle.firstMs);
        this.failedAt.delete(serial);
        return read;
      } catch (error) {
        this.deps.log?.(`screen reader on ${serial}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    this.failedAt.set(serial, this.now());
    await this.stop(serial);
    return undefined;
  }

  /** True while the helper runs, so a read costs milliseconds. */
  running(serial: string): boolean {
    return this.sessions.has(serial);
  }

  /** Ends the helper on a phone. Android allows only one reader at a time, and uiautomator is another one. */
  async stop(serial: string): Promise<void> {
    const session = this.sessions.get(serial);
    this.sessions.delete(serial);
    try {
      (await session)?.close("Stopped.");
    } catch {
      // It never started.
    }
  }

  stopAll(): void {
    for (const serial of this.sessions.keys()) void this.stop(serial);
  }

  private session(serial: string): Promise<ReaderSession> {
    const running = this.sessions.get(serial);
    if (running !== undefined) return running;
    const started = this.start(serial, () => {
      if (this.sessions.get(serial) === started) this.sessions.delete(serial);
    });
    this.sessions.set(serial, started);
    started.catch(() => {
      if (this.sessions.get(serial) === started) this.sessions.delete(serial);
    });
    return started;
  }

  private async start(serial: string, onClose: () => void): Promise<ReaderSession> {
    await this.deps.runAdb(["-s", serial, "push", this.deps.dexPath, DEVICE_SCREEN_READER_DEX_PATH], {
      timeoutMs: 15_000,
    });
    const process = this.deps.spawnAdb([
      "-s",
      serial,
      "shell",
      "-T",
      `CLASSPATH=${DEVICE_SCREEN_READER_DEX_PATH}`,
      "app_process",
      "/",
      SCREEN_READER_CLASS,
    ]);
    const session = new ReaderSession(process, this.deps.idleMs ?? IDLE_MS, onClose);
    await session.ready();
    return session;
  }
}
