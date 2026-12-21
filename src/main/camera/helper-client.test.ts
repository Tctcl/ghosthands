import { Duplex } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import {
  HelperClient,
  HelperOutputParser,
  encodeControlLine,
  encodeFrame,
  nv12FrameBytes,
  spawnHelper,
  type HelperControlMessage,
  type HelperProcess,
} from "./helper-client.js";

class FakeHelper implements HelperProcess {
  readonly stdin: Duplex;
  readonly stdout: Duplex;
  readonly stderr = null;
  readonly written: Buffer[] = [];
  readonly kill = vi.fn<() => boolean>(() => true);
  private readonly exitListeners: ((code: number | null) => void)[] = [];
  private readonly errorListeners: ((error: Error) => void)[] = [];

  constructor() {
    const written = this.written;
    this.stdin = new Duplex({
      read() {},
      write(chunk: Buffer, _encoding, callback) {
        written.push(chunk);
        callback();
      },
    });
    this.stdout = new Duplex({
      read() {},
      write(_chunk, _encoding, callback) {
        callback();
      },
    });
  }

  once(event: "exit", listener: (code: number | null) => void): unknown;
  once(event: "error", listener: (error: Error) => void): unknown;
  once(event: "exit" | "error", listener: ((code: number | null) => void) | ((error: Error) => void)): unknown {
    if (event === "exit") this.exitListeners.push(listener as (code: number | null) => void);
    else this.errorListeners.push(listener as (error: Error) => void);
    return this;
  }

  reply(message: Record<string, unknown>): void {
    this.stdout.push(Buffer.from(JSON.stringify(message) + "\n"));
  }

  exit(code: number | null): void {
    for (const listener of this.exitListeners) listener(code);
  }
}

function textOf(buffer: Buffer): string {
  return buffer.toString("utf8");
}

describe("helper framing", () => {
  it("encodes a control line as UTF-8 JSON with a newline", () => {
    expect(textOf(encodeControlLine({ type: "start", width: 1280 }))).toBe('{"type":"start","width":1280}\n');
  });

  it("encodes a frame as a big-endian length prefix plus bytes", () => {
    const encoded = encodeFrame(new Uint8Array([1, 2, 3]));
    expect([...encoded]).toEqual([0, 0, 0, 3, 1, 2, 3]);
    expect(() => encodeFrame(new Uint8Array())).toThrow(/empty/);
  });

  it("computes NV12 frame sizes", () => {
    expect(nv12FrameBytes(1280, 720)).toBe(1_382_400);
    expect(nv12FrameBytes(2, 2)).toBe(6);
  });

  it("parses JSON lines and length-prefixed frames split across chunks", () => {
    const parser = new HelperOutputParser();
    const frame = encodeFrame(new Uint8Array([9, 8, 7]));
    const all = Buffer.concat([Buffer.from('{"type":"started"}\n'), frame, Buffer.from('{"type":"status","ok":true}\n')]);
    expect(parser.feed(all.subarray(0, 5))).toEqual([]);
    const rest = parser.feed(all.subarray(5));
    expect(rest).toEqual([
      { kind: "control", message: { type: "started" } },
      { kind: "frame", data: new Uint8Array([9, 8, 7]) },
      { kind: "control", message: { type: "status", ok: true } },
    ]);
  });

  it("rejects malformed JSON and oversized frames", () => {
    expect(() => new HelperOutputParser().feed(Buffer.from("not json\n"))).toThrow(/frame length/);
    expect(() => new HelperOutputParser().feed(Buffer.from("{nope}\n"))).toThrow(/invalid JSON/);
    expect(() => new HelperOutputParser().feed(Buffer.from([0x7f, 0xff, 0xff, 0xff]))).toThrow(/invalid frame length/);
  });
});

describe("HelperClient", () => {
  it("starts, pushes raw frames and stops with the fake child process", async () => {
    const child = new FakeHelper();
    const client = new HelperClient(child, 500);
    const controls: HelperControlMessage[] = [];
    client.onControl((message) => controls.push(message));

    const starting = client.start({ width: 2, height: 2, fps: 30 });
    expect(textOf(child.written[0] ?? Buffer.alloc(0))).toBe(
      '{"type":"start","width":2,"height":2,"fps":30,"pixelFormat":"nv12"}\n',
    );
    child.reply({ type: "started" });
    await starting;

    client.pushFrame(new Uint8Array([1, 2, 3, 4, 5, 6]));
    expect([...child.written[1] ?? []]).toEqual([0, 0, 0, 6, 1, 2, 3, 4, 5, 6]);

    const stopping = client.stop();
    expect(textOf(child.written[2] ?? Buffer.alloc(0))).toBe('{"type":"stop"}\n');
    child.reply({ type: "stopped" });
    await stopping;
    expect(child.kill).toHaveBeenCalled();
    expect(controls.map((message) => message.type)).toEqual(["started", "stopped"]);
  });

  it("rejects start when the helper reports an error or exits", async () => {
    const child = new FakeHelper();
    const client = new HelperClient(child, 500);
    const starting = client.start({ width: 16, height: 16, fps: 30 });
    child.reply({ type: "error", message: "no camera device" });
    await expect(starting).rejects.toThrow("no camera device");

    const next = client.start({ width: 16, height: 16, fps: 30 });
    child.exit(3);
    await expect(next).rejects.toThrow(/exited with code 3/);
  });

  it("refuses frames before start", () => {
    const client = new HelperClient(new FakeHelper(), 500);
    expect(() => client.pushFrame(new Uint8Array([1]))).toThrow(/Start the camera helper/);
  });

  it("starts a helper with an argument array", async () => {
    const spawned = spawnHelper(process.execPath, ["-e", "process.exit(0)"]);
    spawned.once("error", () => undefined);
    expect(spawned.stdin).not.toBeNull();
    await new Promise<void>((resolve) => spawned.once("exit", () => resolve()));
  });
});
