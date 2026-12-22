import { SwitchTimeoutError, type ByteSocket } from "./tcp.js";

/** Scripted in-memory ByteSocket for unit tests. No network or Switch is needed. */

export interface FakeSocketOptions {
  readonly incoming?: Buffer | string;
  readonly onWrite?: (data: Buffer, socket: FakeByteSocket) => void | Promise<void>;
  readonly onClose?: () => void;
  readonly ended?: boolean;
  readonly readError?: Error;
}

export class FakeByteSocket implements ByteSocket {
  readonly writes: Buffer[] = [];
  closed = false;
  private buffer: Buffer;
  private ended: boolean;
  private readonly onWrite: ((data: Buffer, socket: FakeByteSocket) => void | Promise<void>) | undefined;
  private readonly onClose: (() => void) | undefined;
  private readonly readError: Error | undefined;

  constructor(options: FakeSocketOptions = {}) {
    const incoming = options.incoming;
    this.buffer =
      incoming === undefined ? Buffer.alloc(0) : typeof incoming === "string" ? Buffer.from(incoming, "utf8") : Buffer.from(incoming);
    this.ended = options.ended ?? false;
    this.onWrite = options.onWrite;
    this.onClose = options.onClose;
    this.readError = options.readError;
  }

  get text(): string {
    return Buffer.concat(this.writes).toString("utf8");
  }

  push(data: Buffer | string): void {
    const chunk = typeof data === "string" ? Buffer.from(data, "utf8") : data;
    this.buffer = this.buffer.length === 0 ? Buffer.from(chunk) : Buffer.concat([this.buffer, chunk]);
  }

  end(): void {
    this.ended = true;
  }

  private checkError(): void {
    if (this.readError !== undefined) throw this.readError;
  }

  async write(data: Buffer, _timeoutMs: number): Promise<void> {
    if (this.closed) throw new Error("Socket is closed.");
    const copy = Buffer.from(data);
    this.writes.push(copy);
    if (this.onWrite !== undefined) await this.onWrite(copy, this);
  }

  async readExact(length: number, timeoutMs: number): Promise<Buffer> {
    this.checkError();
    if (this.buffer.length < length) {
      throw new SwitchTimeoutError(`fake socket has ${this.buffer.length} of ${length} bytes (timeout ${timeoutMs} ms)`);
    }
    const output = this.buffer.subarray(0, length);
    this.buffer = this.buffer.subarray(length);
    return Buffer.from(output);
  }

  async readLine(maxBytes: number, timeoutMs: number): Promise<string> {
    this.checkError();
    const newline = this.buffer.indexOf(0x0a);
    if (newline < 0) {
      throw new SwitchTimeoutError(`fake socket has no line (max ${maxBytes}, timeout ${timeoutMs} ms)`);
    }
    const line = this.buffer.subarray(0, newline);
    this.buffer = this.buffer.subarray(newline + 1);
    return line.toString("utf8").replace(/\r$/, "");
  }

  async readUntilMarker(marker: Buffer, maxBytes: number, timeoutMs: number): Promise<Buffer> {
    this.checkError();
    const index = this.buffer.indexOf(marker);
    if (index < 0) {
      throw new SwitchTimeoutError(`fake socket has no marker (max ${maxBytes}, timeout ${timeoutMs} ms)`);
    }
    const end = index + marker.length;
    const output = this.buffer.subarray(0, end);
    this.buffer = this.buffer.subarray(end);
    return Buffer.from(output);
  }

  async readChunk(timeoutMs: number): Promise<Buffer | undefined> {
    this.checkError();
    if (this.buffer.length > 0) {
      const output = this.buffer;
      this.buffer = Buffer.alloc(0);
      return Buffer.from(output);
    }
    if (this.ended) return undefined;
    throw new SwitchTimeoutError(`fake socket has no data (timeout ${timeoutMs} ms)`);
  }

  async readToEnd(maxBytes: number, timeoutMs: number): Promise<Buffer> {
    this.checkError();
    if (!this.ended) {
      throw new SwitchTimeoutError(`fake socket did not end (max ${maxBytes}, timeout ${timeoutMs} ms)`);
    }
    const output = this.buffer;
    this.buffer = Buffer.alloc(0);
    return Buffer.from(output);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.onClose?.();
  }
}
