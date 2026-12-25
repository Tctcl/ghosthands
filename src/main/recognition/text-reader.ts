import type { Box, LineText, Picture } from "./lines.js";

export interface FoundLine extends Box, LineText {}

export interface TextRequest {
  readonly id: number;
  readonly picture: Picture;
  /** Looks for lines first. Without it, the picture is one line. */
  readonly find: boolean;
}

export type TextAnswer = { readonly id: number; readonly lines: readonly FoundLine[] } | { readonly id: number; readonly error: string };

/** The part of Electron's UtilityProcess this needs, so tests can pass a fake. */
export interface TextProcess {
  postMessage(message: TextRequest): void;
  on(event: "message", listener: (answer: TextAnswer) => void): unknown;
  on(event: "exit", listener: (code: number) => void): unknown;
  kill(): boolean;
}

/** Frees the memory of the models when nobody read anything for this long. */
const IDLE_MS = 60_000;
const ANSWER_MS = 30_000;

const RUNTIME_HINT =
  "The text reader could not start. On Windows it needs the Microsoft Visual C++ Redistributable (x64), which Microsoft offers for free. Install it and try again.";

/** Reads text from pictures in its own process, which starts when needed and stops when idle. */
export class TextReader {
  private process: TextProcess | undefined;
  private nextId = 1;
  private readonly waiting = new Map<number, { resolve: (lines: readonly FoundLine[]) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  private idle: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly start: (folder: string) => TextProcess,
    private readonly idleMs = IDLE_MS,
  ) {}

  async read(folder: string, picture: Picture, find: boolean): Promise<readonly FoundLine[]> {
    clearTimeout(this.idle);
    const process = this.process ?? this.launch(folder);
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.stop("Reading the text took too long. Try again.");
      }, ANSWER_MS);
      this.waiting.set(id, { resolve, reject, timer });
      process.postMessage({ id, picture, find });
    });
  }

  stop(reason = "Reading text was stopped."): void {
    const process = this.process;
    this.process = undefined;
    this.fail(reason);
    process?.kill();
  }

  private launch(folder: string): TextProcess {
    const process = this.start(folder);
    this.process = process;
    process.on("message", (answer) => {
      const waiter = this.waiting.get(answer.id);
      if (waiter === undefined) return;
      this.waiting.delete(answer.id);
      clearTimeout(waiter.timer);
      if ("error" in answer) waiter.reject(new Error(`The text could not be read: ${answer.error}`));
      else waiter.resolve(answer.lines);
      if (this.waiting.size > 0) return;
      clearTimeout(this.idle);
      this.idle = setTimeout(() => this.stop(), this.idleMs);
    });
    process.on("exit", () => {
      if (this.process !== process) return;
      this.process = undefined;
      this.fail(RUNTIME_HINT);
    });
    return process;
  }

  private fail(reason: string): void {
    clearTimeout(this.idle);
    for (const { reject, timer } of this.waiting.values()) {
      clearTimeout(timer);
      reject(new Error(reason));
    }
    this.waiting.clear();
  }
}
