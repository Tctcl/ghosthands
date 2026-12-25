import { Duplex } from "node:stream";
import { describe, expect, it, vi, type Mock } from "vitest";
import type { AdbProcess, AdbRunner, AdbSpawner } from "../adb.js";
import type { ForwardTracker } from "../forwards.js";
import { encodeInput, ScrcpySession, type SessionDeps, type SessionEvent, type SessionOptions } from "./session.js";
import { CODEC_H264 } from "./stream.js";

function u32(n: number): number[] {
  return [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
}

const sps = [0, 0, 0, 1, 0x67, 0x64, 0x00, 0x28];
const handshake = [0, ...Array.from({ length: 64 }, () => 0), ...u32(CODEC_H264)];
const session = [...u32(0x8000_0000), ...u32(1080), ...u32(2400)];
const config = [0x40, 0, 0, 0, 0, 0, 0, 0, ...u32(sps.length), ...sps];
const keyFrame = [0x20, 0, 0, 0, 0, 0, 0, 1, ...u32(1), 0xaa];

function fakeSocket(written: Buffer[] = []): Duplex {
  return new Duplex({
    read() {},
    write(chunk: Buffer, _encoding, callback) {
      written.push(chunk);
      callback();
    },
  });
}

function setup(options: { forwards?: ForwardTracker; session?: SessionOptions } = {}) {
  const adbCalls: string[][] = [];
  const runAdb = vi.fn<AdbRunner>(async (args) => {
    adbCalls.push([...args]);
    return Buffer.from(args.includes("tcp:0") ? "27183\n" : "");
  });
  const server: AdbProcess & { kill: Mock<() => boolean> } = {
    stdout: null,
    stderr: null,
    once: () => server,
    kill: vi.fn<() => boolean>(() => true),
  };
  const spawnAdb = vi.fn<AdbSpawner>(() => server);
  const controlWrites: Buffer[] = [];
  let connects = 0;
  let video: Duplex | undefined;
  const connect = vi.fn<(port: number) => Duplex>(() => {
    connects++;
    if (connects === 1) {
      // The server isn't listening yet: adb accepts, then closes at once.
      const early = fakeSocket();
      setImmediate(() => early.destroy());
      return early;
    }
    if (connects === 2) {
      video = fakeSocket();
      video.push(Buffer.from([...handshake, ...session, ...config]));
      return video;
    }
    return fakeSocket(controlWrites);
  });
  const events: SessionEvent[] = [];
  const deps: SessionDeps = {
    runAdb,
    spawnAdb,
    connect,
    serverPath: "/tmp/scrcpy-server",
    serverVersion: "5.1",
    sleep: async () => undefined,
    ...(options.forwards === undefined ? {} : { forwards: options.forwards }),
  };
  const s = new ScrcpySession("SERIAL", deps, (event) => events.push(event), options.session);
  return { s, events, adbCalls, server, spawnAdb, controlWrites, pushVideo: (bytes: number[]) => video?.push(Buffer.from(bytes)) };
}

describe("ScrcpySession", () => {
  it("pushes the server, forwards a port, starts it and streams video", async () => {
    const { s, events, adbCalls, spawnAdb, pushVideo } = setup();
    await s.start();
    expect(adbCalls[0]).toEqual(["-s", "SERIAL", "push", "/tmp/scrcpy-server", "/data/local/tmp/ghosthands-scrcpy-server.jar"]);
    expect(adbCalls[1]?.slice(0, 4)).toEqual(["-s", "SERIAL", "forward", "tcp:0"]);
    expect(spawnAdb.mock.calls[0]?.[0]).toContain("5.1");

    pushVideo(keyFrame);
    await new Promise((resolve) => setImmediate(resolve));

    expect(events.map((e) => e.type)).toEqual(["status", "status", "config", "frame"]);
    expect(events[1]).toEqual({ type: "status", status: "running" });
    expect(events[2]).toEqual({ type: "config", codec: "avc1.640028", width: 1080, height: 2400 });
    expect(s.size()).toEqual({ width: 1080, height: 2400 });
  });

  it("opens a room with new_display and sends start_app into the virtual display", async () => {
    const { s, spawnAdb, controlWrites, pushVideo } = setup({
      session: {
        display: "room-1",
        app: "com.example.app",
        virtualDisplay: { width: 1080, height: 1920, dpi: 320 },
      },
    });
    await s.start();
    expect(spawnAdb.mock.calls[0]?.[0]).toContain("new_display=1080x1920/320");
    expect(spawnAdb.mock.calls[0]?.[0]).toContain("control=true");

    // start_app goes out as soon as the control socket is open, before any video frame.
    const startApp = controlWrites.find((message) => message[0] === 16);
    expect(startApp).toBeDefined();
    expect(startApp?.[1]).toBe("com.example.app".length);
    expect(startApp?.subarray(2).toString("utf8")).toBe("com.example.app");

    pushVideo(keyFrame);
    await new Promise((resolve) => setImmediate(resolve));
    // Only one start_app message is sent for the room.
    expect(controlWrites.filter((message) => message[0] === 16)).toHaveLength(1);
  });

  it("connect without waking: keeps the phone screen off with the control message and no wake key", async () => {
    const { s, spawnAdb, controlWrites } = setup({
      session: { keepScreenOff: true },
    });
    await s.start();
    const args = spawnAdb.mock.calls[0]?.[0] ?? [];
    expect(args).toContain("power_off_on_close=true");
    expect(controlWrites[0]).toEqual(Buffer.from([10, 0]));
    // Nothing sent KEYCODE_WAKEUP (224) while connecting.
    for (const message of controlWrites) {
      expect(message[0] === 0 && message.readInt32BE(2) === 224).toBe(false);
    }
    s.stop();
  });

  it("mirrors a physical display id when the session names one", async () => {
    const { s, spawnAdb } = setup({ session: { display: "display-2", androidDisplayId: 2 } });
    await s.start();
    expect(spawnAdb.mock.calls[0]?.[0]).toContain("display_id=2");
    s.stop();
  });

  it("sends input on the control socket and cleans up on stop", async () => {
    const { s, events, adbCalls, server, controlWrites } = setup();
    await s.start();
    s.input({ kind: "touch", action: "down", x: 10, y: 20 });
    expect(controlWrites).toHaveLength(1);
    expect(controlWrites[0]?.[0]).toBe(2);

    s.stop();
    expect(server.kill).toHaveBeenCalled();
    expect(adbCalls.at(-1)).toEqual(["-s", "SERIAL", "forward", "--remove", "tcp:27183"]);
    expect(events.at(-1)).toEqual({ type: "status", status: "stopped" });
  });

  it("creates a UHID keyboard once and types only after Android has registered it", async () => {
    const { s, controlWrites } = setup();
    await s.start();
    s.input({ kind: "hidKey", key: "right", modifiers: { alt: true } });
    s.input({ kind: "hidText", text: "12" });
    expect(controlWrites.map((message) => message[0])).toEqual([12]);
    await vi.waitFor(() => expect(controlWrites.length).toBeGreaterThan(1));
    expect(controlWrites.filter((message) => message[0] === 12)).toHaveLength(1);
    expect(controlWrites.filter((message) => message[0] === 13)).toHaveLength(6);
  });

  it("wakes the device with KEYCODE_WAKEUP down then up", async () => {
    const { s, controlWrites } = setup();
    await s.start();
    s.wake();
    expect(controlWrites).toHaveLength(2);
    const [down, up] = controlWrites;
    expect(down?.subarray(0, 2)).toEqual(Buffer.from([0, 0]));
    expect(up?.subarray(0, 2)).toEqual(Buffer.from([0, 1]));
    expect(down?.readInt32BE(2)).toBe(224);
    expect(up?.readInt32BE(2)).toBe(224);
  });

  it("records its port forward and removes it on stop", async () => {
    const add = vi.fn<(serial: string, port: number) => void>();
    const remove = vi.fn<(serial: string, port: number) => void>();
    const { s } = setup({ forwards: { add, remove } });
    await s.start();
    expect(add).toHaveBeenCalledWith("SERIAL", 27183);
    s.stop();
    expect(remove).toHaveBeenCalledWith("SERIAL", 27183);
  });

  it("removes its port forward when the session fails", async () => {
    const add = vi.fn<(serial: string, port: number) => void>();
    const remove = vi.fn<(serial: string, port: number) => void>();
    const server: AdbProcess = {
      stdout: null,
      stderr: null,
      once: () => server,
      kill: () => true,
    };
    const failing = new ScrcpySession(
      "SERIAL",
      {
        runAdb: async (args) => Buffer.from(args.includes("tcp:0") ? "27184\n" : ""),
        spawnAdb: () => server,
        connect: () => {
          throw new Error("no socket");
        },
        serverPath: "x",
        serverVersion: "5.1",
        sleep: async () => undefined,
        forwards: { add, remove },
      },
      () => undefined,
    );
    await failing.start();
    expect(add).toHaveBeenCalledWith("SERIAL", 27184);
    expect(remove).toHaveBeenCalledWith("SERIAL", 27184);
  });

  it("reports an error when adb fails", async () => {
    const events: SessionEvent[] = [];
    const s = new ScrcpySession(
      "SERIAL",
      {
        runAdb: async () => {
          throw new Error("adb: device offline");
        },
        spawnAdb: vi.fn<AdbSpawner>(),
        connect: vi.fn<(port: number) => Duplex>(),
        serverPath: "x",
        serverVersion: "5.1",
      },
      (event) => events.push(event),
    );
    await s.start();
    expect(events.at(-1)).toEqual({ type: "status", status: "error", message: "adb: device offline" });
  });
});

const size = { width: 1080, height: 2400 };

function pointerIdOf(message: Uint8Array | undefined): bigint | undefined {
  return message === undefined ? undefined : Buffer.from(message.subarray(2, 10)).readBigInt64BE(0);
}

describe("encodeInput", () => {
  it("sends a key as down then up", () => {
    const messages = encodeInput({ kind: "key", keycode: 4, ctrl: false }, size);
    expect(messages.map((m) => m[1])).toEqual([0, 1]);
  });

  it("sends zero pressure when a touch ends", () => {
    const [up] = encodeInput({ kind: "touch", action: "up", x: 1, y: 1 }, size);
    expect(up === undefined ? undefined : Buffer.from(up.subarray(22, 24)).toString("hex")).toBe("0000");
  });

  it("uses the generic finger pointer id when none is given", () => {
    const [down] = encodeInput({ kind: "touch", action: "down", x: 1, y: 1 }, size);
    expect(pointerIdOf(down)).toBe(-2n);
  });

  it("encodes an explicit pointer id, including zero", () => {
    const [zero] = encodeInput({ kind: "touch", action: "down", x: 1, y: 1, pointerId: 0 }, size);
    const [three] = encodeInput({ kind: "touch", action: "move", x: 1, y: 1, pointerId: 3 }, size);
    expect(pointerIdOf(zero)).toBe(0n);
    expect(pointerIdOf(three)).toBe(3n);
  });
});
