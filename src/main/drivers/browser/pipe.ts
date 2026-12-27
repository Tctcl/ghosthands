import type { Readable, Writable } from "node:stream";

/** The Chrome DevTools Protocol, as far as the driver needs it. */
export interface Cdp {
  readonly open: boolean;
  /** Rejects with ConnectionLost when nobody can know whether the command ran. */
  send<T = unknown>(method: string, params?: Readonly<Record<string, unknown>>, sessionId?: string): Promise<T>;
  onEvent(listener: (event: CdpEvent) => void): () => void;
  onClose(listener: () => void): () => void;
}

export interface CdpEvent {
  readonly method: string;
  readonly params: Readonly<Record<string, unknown>>;
  readonly sessionId?: string;
}

/** The connection broke, or the browser didn't answer in time. */
export class ConnectionLost extends Error {}

interface Waiting {
  readonly sessionId: string | undefined;
  readonly timer: NodeJS.Timeout;
  resolve(value: unknown): void;
  reject(error: Error): void;
}

const ANSWER_MS = 15_000;

/** JSON messages with a zero byte after each, over the two pipes the browser got when it was started. */
export class CdpPipe implements Cdp {
  open = true;
  private lastId = 0;
  private parts: Buffer[] = [];
  private readonly waiting = new Map<number, Waiting>();
  private readonly listeners = new Set<(event: CdpEvent) => void>();
  private readonly closers = new Set<() => void>();

  constructor(
    private readonly toBrowser: Writable,
    fromBrowser: Readable,
    private readonly answerMs = ANSWER_MS,
  ) {
    fromBrowser.on("data", (chunk: Buffer) => this.read(chunk));
    for (const stream of [toBrowser, fromBrowser]) {
      stream.on("error", () => this.end());
      stream.on("close", () => this.end());
    }
  }

  send<T = unknown>(method: string, params: Readonly<Record<string, unknown>> = {}, sessionId?: string): Promise<T> {
    if (!this.open) return Promise.reject(new ConnectionLost("The browser is closed."));
    this.lastId += 1;
    const id = this.lastId;
    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting.delete(id);
        reject(new ConnectionLost(`The browser didn't answer ${method} in time.`));
      }, this.answerMs);
      this.waiting.set(id, { sessionId, timer, resolve, reject });
      this.toBrowser.write(`${JSON.stringify({ id, method, params, ...(sessionId === undefined ? {} : { sessionId }) })}\0`);
    }) as Promise<T>;
  }

  onEvent(listener: (event: CdpEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  onClose(listener: () => void): () => void {
    this.closers.add(listener);
    return () => this.closers.delete(listener);
  }

  end(): void {
    if (!this.open) return;
    this.open = false;
    for (const id of this.waiting.keys()) this.settle(id)?.reject(new ConnectionLost("The browser is closed."));
    for (const close of this.closers) close();
  }

  private settle(id: number): Waiting | undefined {
    const waiting = this.waiting.get(id);
    if (waiting === undefined) return undefined;
    this.waiting.delete(id);
    clearTimeout(waiting.timer);
    return waiting;
  }

  private read(chunk: Buffer): void {
    let from = 0;
    for (let end = chunk.indexOf(0); end >= 0; end = chunk.indexOf(0, from)) {
      this.parts.push(chunk.subarray(from, end));
      const text = Buffer.concat(this.parts).toString("utf8");
      this.parts = [];
      from = end + 1;
      this.handle(text);
    }
    if (from < chunk.length) this.parts.push(chunk.subarray(from));
  }

  private handle(text: string): void {
    let message: {
      readonly id?: number;
      readonly method?: string;
      readonly params?: Record<string, unknown>;
      readonly sessionId?: string;
      readonly result?: unknown;
      readonly error?: { readonly message?: string };
    };
    try {
      message = JSON.parse(text) as typeof message;
    } catch {
      this.end();
      return;
    }
    if (message.id !== undefined) {
      const waiting = this.settle(message.id);
      if (message.error === undefined) waiting?.resolve(message.result);
      else waiting?.reject(new Error(message.error.message ?? "The browser refused the command."));
      return;
    }
    if (message.method === undefined) return;
    // A session that is gone never answers what was still open.
    if (message.method === "Target.detachedFromTarget") {
      for (const [id, waiting] of this.waiting) {
        if (waiting.sessionId !== undefined && waiting.sessionId === message.params?.["sessionId"]) {
          this.settle(id)?.reject(new ConnectionLost("The connection to the page is gone."));
        }
      }
    }
    const event: CdpEvent = {
      method: message.method,
      params: message.params ?? {},
      ...(message.sessionId === undefined ? {} : { sessionId: message.sessionId }),
    };
    for (const listener of this.listeners) listener(event);
  }
}
