import type { Readable, Writable } from "node:stream";
import { StringDecoder } from "node:string_decoder";
import { z } from "zod";

/** Newline-delimited JSON-RPC 2.0, the transport ACP agents speak over stdio. */

const MAX_LINE_CHARS = 16 * 1024 * 1024;

/** Reassembles newline-delimited JSON messages from arbitrary stream chunks. */
export class LineFramer {
  private readonly decoder = new StringDecoder("utf8");
  private buffer = "";

  push(chunk: string | Uint8Array): string[] {
    this.buffer += typeof chunk === "string" ? chunk : this.decoder.write(Buffer.from(chunk));
    const lines: string[] = [];
    let newline = this.buffer.indexOf("\n");
    while (newline !== -1) {
      let line = this.buffer.slice(0, newline);
      this.buffer = this.buffer.slice(newline + 1);
      if (line.endsWith("\r")) line = line.slice(0, -1);
      if (line.trim() !== "") lines.push(line);
      newline = this.buffer.indexOf("\n");
    }
    if (this.buffer.length > MAX_LINE_CHARS) this.buffer = "";
    return lines;
  }
}

export class JsonRpcError extends Error {
  override name = "JsonRpcError";
  readonly code: number;
  readonly data: unknown;

  constructor(code: number, message: string, data?: unknown) {
    super(message);
    this.code = code;
    this.data = data;
  }
}

const idSchema = z.union([z.string(), z.number()]);
const rpcErrorSchema = z.object({
  code: z.number(),
  message: z.string(),
  data: z.unknown().optional(),
});
const incomingSchema = z.object({
  jsonrpc: z.literal("2.0").optional(),
  id: idSchema.optional(),
  method: z.string().optional(),
  params: z.unknown().optional(),
  result: z.unknown().optional(),
  error: rpcErrorSchema.optional(),
});

export type JsonRpcId = string | number;

export interface JsonRpcHandler {
  /** Answers a request the other side sent. Throw JsonRpcError for a JSON-RPC error reply. */
  request(method: string, params: unknown): Promise<unknown> | unknown;
  /** Handles a notification. Errors are ignored. */
  notification(method: string, params: unknown): void;
}

interface Pending {
  readonly resolve: (value: unknown) => void;
  readonly reject: (error: Error) => void;
}

/**
 * A small JSON-RPC 2.0 client over a readable/writable stream pair. Every
 * message is newline-delimited JSON; malformed lines and unknown replies are
 * ignored rather than crashing the session.
 */
export class JsonRpcClient {
  private nextId = 1;
  private readonly pending = new Map<JsonRpcId, Pending>();
  private readonly framer = new LineFramer();
  private readonly onData: (chunk: Buffer | string) => void;
  private closed = false;

  constructor(
    private readonly input: Readable,
    private readonly output: Writable,
    private readonly handler: JsonRpcHandler,
  ) {
    this.onData = (chunk) => this.receive(chunk);
    input.on("data", this.onData);
    input.on("error", () => this.failAll(new Error("The agent connection failed.")));
    output.on("error", () => this.failAll(new Error("The agent connection failed.")));
  }

  request(method: string, params: unknown): Promise<unknown> {
    if (this.closed) return Promise.reject(new Error("The agent connection is closed."));
    const id = this.nextId++;
    return new Promise<unknown>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      try {
        this.write({ jsonrpc: "2.0", id, method, ...(params === undefined ? {} : { params }) });
      } catch (error) {
        this.pending.delete(id);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  notify(method: string, params?: unknown): void {
    if (this.closed) return;
    this.write({ jsonrpc: "2.0", method, ...(params === undefined ? {} : { params }) });
  }

  close(error = new Error("The agent connection was closed.")): void {
    if (this.closed) return;
    this.closed = true;
    this.input.off("data", this.onData);
    this.failAll(error);
  }

  private write(message: Record<string, unknown>): void {
    if (this.closed) throw new Error("The agent connection is closed.");
    this.output.write(`${JSON.stringify(message)}\n`);
  }

  private failAll(error: Error): void {
    const pending = [...this.pending.values()];
    this.pending.clear();
    for (const entry of pending) entry.reject(error);
  }

  private receive(chunk: Buffer | string): void {
    for (const line of this.framer.push(chunk)) this.handleLine(line);
  }

  private handleLine(line: string): void {
    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch {
      return;
    }
    const parsed = incomingSchema.safeParse(value);
    if (!parsed.success) return;
    const message = parsed.data;
    if (message.method !== undefined) {
      if (message.id !== undefined) this.handleRequest(message.id, message.method, message.params);
      else this.handleNotification(message.method, message.params);
      return;
    }
    if (message.id === undefined) return;
    const pending = this.pending.get(message.id);
    if (pending === undefined) return;
    this.pending.delete(message.id);
    if (message.error !== undefined) {
      pending.reject(new JsonRpcError(message.error.code, message.error.message, message.error.data));
      return;
    }
    pending.resolve(message.result);
  }

  private handleNotification(method: string, params: unknown): void {
    try {
      this.handler.notification(method, params);
    } catch {
      // Notifications never get a reply; a broken one is ignored.
    }
  }

  private handleRequest(id: JsonRpcId, method: string, params: unknown): void {
    void Promise.resolve()
      .then(() => this.handler.request(method, params))
      .then(
        (result) => {
          this.reply({ jsonrpc: "2.0", id, result: result === undefined ? null : result });
        },
        (error: unknown) => {
          const rpcError =
            error instanceof JsonRpcError
              ? error
              : new JsonRpcError(-32603, error instanceof Error ? error.message : "Internal error.");
          this.reply({
            jsonrpc: "2.0",
            id,
            error: {
              code: rpcError.code,
              message: rpcError.message,
              ...(rpcError.data === undefined ? {} : { data: rpcError.data }),
            },
          });
        },
      );
  }

  private reply(message: Record<string, unknown>): void {
    if (this.closed) return;
    try {
      this.write(message);
    } catch {
      // The process went away while we were answering.
    }
  }
}
