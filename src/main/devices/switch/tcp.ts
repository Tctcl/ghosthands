import { createConnection, type Socket } from "node:net";

/** Small buffered TCP socket with a timeout on every operation, used by Switch clients. */

export interface OpenSocketOptions {
  readonly host: string;
  readonly port: number;
  readonly timeoutMs: number;
  readonly label: string;
}

export interface ByteSocket {
  write(data: Buffer, timeoutMs: number): Promise<void>;
  readExact(length: number, timeoutMs: number): Promise<Buffer>;
  readLine(maxBytes: number, timeoutMs: number): Promise<string>;
  readUntilMarker(marker: Buffer, maxBytes: number, timeoutMs: number): Promise<Buffer>;
  readChunk(timeoutMs: number): Promise<Buffer | undefined>;
  readToEnd(maxBytes: number, timeoutMs: number): Promise<Buffer>;
  close(): void;
}

export type SocketOpener = (options: OpenSocketOptions) => Promise<ByteSocket>;

export class SwitchTimeoutError extends Error {
  override name = "SwitchTimeoutError";
}

export class SwitchConnectionError extends Error {
  override name = "SwitchConnectionError";
}

const CONNECT_TIMEOUT_MS = 2_000;

class NodeByteSocket implements ByteSocket {
  private buffer: Buffer = Buffer.alloc(0);
  private ended = false;
  private failure: Error | undefined;
  private wake: (() => void) | undefined;
  private closed = false;

  constructor(
    private readonly socket: Socket,
    private readonly label: string,
  ) {
    this.socket.setNoDelay(true);
    this.socket.on("data", (chunk: Buffer) => {
      this.buffer = this.buffer.length === 0 ? chunk : Buffer.concat([this.buffer, chunk]);
      this.notify();
    });
    this.socket.on("end", () => {
      this.ended = true;
      this.notify();
    });
    this.socket.on("close", () => {
      this.ended = true;
      this.notify();
    });
    this.socket.on("error", (error: Error) => {
      this.failure = error;
      this.ended = true;
      this.notify();
    });
  }

  private notify(): void {
    const callback = this.wake;
    this.wake = undefined;
    callback?.();
  }

  private waitForChange(timeoutMs: number): Promise<void> {
    if (this.buffer.length > 0 || this.ended || this.failure !== undefined) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        this.wake = undefined;
        reject(
          new SwitchTimeoutError(
            `${this.label} did not answer within ${Math.round(timeoutMs / 100) / 10} seconds. Check that the Switch is on and reachable on the network.`,
          ),
        );
      }, timeoutMs);
      this.wake = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      };
    });
  }

  async write(data: Buffer, timeoutMs: number): Promise<void> {
    if (this.closed) throw new SwitchConnectionError(`${this.label} is closed.`);
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        reject(new SwitchTimeoutError(`${this.label} did not accept data within ${timeoutMs} ms.`));
      }, timeoutMs);
      this.socket.write(data, (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (error !== null && error !== undefined) reject(error);
        else resolve();
      });
    });
  }

  async readExact(length: number, timeoutMs: number): Promise<Buffer> {
    const deadline = Date.now() + timeoutMs;
    while (this.buffer.length < length) {
      if (this.failure !== undefined) throw this.failure;
      if (this.ended) {
        throw new SwitchConnectionError(
          `${this.label} closed the connection after ${this.buffer.length} of ${length} bytes.`,
        );
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        throw new SwitchTimeoutError(`${this.label} did not send ${length} bytes within ${timeoutMs} ms.`);
      }
      await this.waitForChange(remaining);
    }
    const output = this.buffer.subarray(0, length);
    this.buffer = this.buffer.subarray(length);
    return Buffer.from(output);
  }

  async readLine(maxBytes: number, timeoutMs: number): Promise<string> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const newline = this.buffer.indexOf(0x0a);
      if (newline >= 0) {
        if (newline > maxBytes) throw new SwitchConnectionError(`${this.label} sent a line that is too long.`);
        const line = this.buffer.subarray(0, newline);
        this.buffer = this.buffer.subarray(newline + 1);
        return line.toString("utf8").replace(/\r$/, "");
      }
      if (this.buffer.length > maxBytes) throw new SwitchConnectionError(`${this.label} sent a line that is too long.`);
      if (this.failure !== undefined) throw this.failure;
      if (this.ended) {
        throw new SwitchConnectionError(`${this.label} closed the connection before the line ended.`);
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        throw new SwitchTimeoutError(`${this.label} did not send a line within ${timeoutMs} ms.`);
      }
      await this.waitForChange(remaining);
    }
  }

  async readUntilMarker(marker: Buffer, maxBytes: number, timeoutMs: number): Promise<Buffer> {
    if (marker.length === 0) throw new Error("A marker is required.");
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const index = this.buffer.indexOf(marker);
      if (index >= 0) {
        const end = index + marker.length;
        if (end > maxBytes) throw new SwitchConnectionError(`${this.label} sent more than ${maxBytes} bytes.`);
        const output = this.buffer.subarray(0, end);
        this.buffer = this.buffer.subarray(end);
        return Buffer.from(output);
      }
      if (this.buffer.length > maxBytes) throw new SwitchConnectionError(`${this.label} sent more than ${maxBytes} bytes.`);
      if (this.failure !== undefined) throw this.failure;
      if (this.ended) throw new SwitchConnectionError(`${this.label} closed the connection before the data ended.`);
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        throw new SwitchTimeoutError(`${this.label} did not send the expected data within ${timeoutMs} ms.`);
      }
      await this.waitForChange(remaining);
    }
  }

  async readChunk(timeoutMs: number): Promise<Buffer | undefined> {
    if (this.buffer.length > 0) {
      const output = this.buffer;
      this.buffer = Buffer.alloc(0);
      return output;
    }
    if (this.failure !== undefined) throw this.failure;
    if (this.ended) return undefined;
    await this.waitForChange(timeoutMs);
    if (this.buffer.length > 0) {
      const output = this.buffer;
      this.buffer = Buffer.alloc(0);
      return output;
    }
    if (this.failure !== undefined) throw this.failure;
    return undefined;
  }

  async readToEnd(maxBytes: number, timeoutMs: number): Promise<Buffer> {
    const chunks: Buffer[] = [];
    let total = 0;
    for (;;) {
      const chunk = await this.readChunk(timeoutMs);
      if (chunk === undefined) break;
      total += chunk.length;
      if (total > maxBytes) throw new SwitchConnectionError(`${this.label} sent more than ${maxBytes} bytes.`);
      chunks.push(chunk);
    }
    return Buffer.concat(chunks, total);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.ended = true;
    this.socket.destroy();
    this.notify();
  }
}

/** Opens a TCP connection with a connect timeout. Every read and write also takes a timeout. */
export const openNodeSocket: SocketOpener = (options) =>
  new Promise<ByteSocket>((resolve, reject) => {
    const { host, port, timeoutMs, label } = options;
    const raw = createConnection({ host, port });
    const socket = new NodeByteSocket(raw, label);
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      raw.destroy();
      reject(
        new SwitchTimeoutError(
          `Could not reach ${label} at ${host}:${port} within ${Math.round(timeoutMs / 100) / 10} seconds. Check that the Switch is on and has the module running.`,
        ),
      );
    }, Math.min(timeoutMs, CONNECT_TIMEOUT_MS));
    raw.once("connect", () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(socket);
    });
    raw.once("error", (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.close();
      reject(
        new SwitchConnectionError(
          `Could not connect to ${label} at ${host}:${port}. Check the Switch IP and that the module is running. (${error.message})`,
        ),
      );
    });
  });
