import { Duplex, PassThrough } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_PRO_SETTINGS, photoRequestSchema, type ProSettings } from "../../shared/pro-camera.js";
import type { AdbProcess, AdbRunner, AdbSpawner } from "../adb.js";
import {
  PRO_FIRST_FRAME_TIMEOUT_MS,
  PRO_PHOTO_TIMEOUT_MS,
  PRO_STALL_MS,
  ProCameraSession,
  proPhotoTimeoutMs,
  type ManagedSoundSession,
  type ProCameraSessionDeps,
  type ProCameraSessionEvent,
} from "./pro-camera-session.js";
import type { CameraSessionEvent, CameraSessionOptions } from "./camera-session.js";

function packet(flags: number, pts: bigint, payload: number[]): Buffer {
  const header = Buffer.alloc(16);
  header.writeInt32BE(flags, 0);
  header.writeBigInt64BE(pts, 4);
  header.writeInt32BE(payload.length, 12);
  return Buffer.concat([header, Buffer.from(payload)]);
}

function jsonFrame(value: unknown): Buffer {
  const payload = Buffer.from(JSON.stringify(value), "utf8");
  const frame = Buffer.alloc(5 + payload.length);
  frame[0] = 0x4a;
  frame.writeInt32BE(payload.length, 1);
  payload.copy(frame, 5);
  return frame;
}

function pictureFrame(data: Uint8Array): Buffer {
  const frame = Buffer.alloc(5 + data.length);
  frame[0] = 0x50;
  frame.writeInt32BE(data.length, 1);
  frame.set(data, 5);
  return frame;
}

const SPS = [0, 0, 0, 1, 0x67, 0x64, 0x00, 0x28];
const IDR = [0, 0, 0, 1, 0x65, 0xaa, 0xbb];
const CONFIG = packet(2, 0n, SPS);
const KEY = packet(1, 33_333n, IDR);

/** The real one, also in tests with fake timers. */
const realSetImmediate = setImmediate;

async function flush(): Promise<void> {
  for (let turn = 0; turn < 3; turn++) await new Promise<void>((resolve) => realSetImmediate(resolve));
}

function fakeSocket(written: Buffer[] = []): Duplex {
  return new Duplex({
    read() {},
    write(chunk: Buffer, _encoding, callback) {
      written.push(chunk);
      callback();
    },
  });
}

function setup(options: { audioSource?: "mic"; sound?: boolean; missingDex?: boolean; emptyVideo?: boolean; silent?: boolean } = {}) {
  const adbCalls: string[][] = [];
  const runAdb = vi.fn<AdbRunner>(async (args) => {
    adbCalls.push([...args]);
    if (args.includes("tcp:0")) {
      const name = args.at(-1) ?? "";
      return Buffer.from(name.includes("control") ? "27185\n" : "27184\n");
    }
    return Buffer.from("");
  });
  const output = new PassThrough();
  if (options.silent !== true) output.write("Ghosthands pro camera listening\n");
  const server: AdbProcess = {
    stdout: output,
    stderr: null,
    once: () => server,
    kill: vi.fn<() => boolean>(() => true),
  };
  const spawnAdb = vi.fn<AdbSpawner>(() => server);
  const video = fakeSocket();
  const controlWritten: Buffer[] = [];
  const control = fakeSocket(controlWritten);
  if (options.emptyVideo !== true) video.push(Buffer.from([...CONFIG, ...KEY]));
  const connect = vi.fn<(port: number) => Duplex>((port) => (port === 27184 ? video : control));
  const events: ProCameraSessionEvent[] = [];
  let soundEvents: ((event: CameraSessionEvent) => void) | undefined;
  let soundOptionsSeen: CameraSessionOptions | undefined;
  const soundStart = vi.fn<() => void>();
  const soundStop = vi.fn<() => void>();
  const sound: ManagedSoundSession = { start: soundStart, stop: soundStop };
  const settings: ProSettings = { ...DEFAULT_PRO_SETTINGS };
  const deps: ProCameraSessionDeps = {
    runAdb,
    spawnAdb,
    connect,
    serverPath: "/tmp/scrcpy-server",
    serverVersion: "5.1",
    dexPath: options.missingDex === true ? undefined : "/tmp/dual-camera.dex",
    exists: (path) => path.endsWith(".dex"),
    ...(options.silent === true ? {} : { sleep: flush }),
    options: {
      settings,
      camera: { kind: "facing", facing: "back" },
      facing: "back",
      width: 1920,
      height: 1080,
      fps: 30,
      ...(options.audioSource === undefined ? {} : { audioSource: options.audioSource }),
    },
    ...(options.sound === true
      ? {
          soundSessionFactory: (soundOptions: CameraSessionOptions, onEvent: (event: CameraSessionEvent) => void) => {
            soundOptionsSeen = soundOptions;
            soundEvents = onEvent;
            return sound;
          },
        }
      : {}),
  };
  const session = new ProCameraSession("SERIAL", deps, (event) => events.push(event));
  return {
    session,
    events,
    adbCalls,
    output,
    spawnAdb,
    video,
    control,
    controlWritten,
    connect,
    soundStart,
    soundStop,
    soundOptions: () => soundOptionsSeen,
    emitSound: (event: CameraSessionEvent) => soundEvents?.(event),
  };
}



describe("ProCameraSession", () => {
  it("pushes the dex, forwards two sockets, runs ProCameraServer and parses video", async () => {
    const { session, events, adbCalls, spawnAdb, connect, controlWritten } = setup();
    await session.start();
    await flush();
    expect(adbCalls[0]).toEqual(["-s", "SERIAL", "push", "/tmp/dual-camera.dex", "/data/local/tmp/ghosthands-dual-camera.dex"]);
    expect(adbCalls.some((args) => args.some((arg) => arg.startsWith("localabstract:ghosthands_pro_video_")))).toBe(true);
    expect(adbCalls.some((args) => args.some((arg) => arg.startsWith("localabstract:ghosthands_pro_control_")))).toBe(true);
    const args = spawnAdb.mock.calls[0]?.[0] ?? [];
    expect(args).toContain("com.ghosthands.dualcam.ProCameraServer");
    expect(args).toContain("run");
    const encoded = args.at(-1) ?? "";
    expect(JSON.parse(Buffer.from(encoded, "base64").toString("utf8"))).toEqual(DEFAULT_PRO_SETTINGS);
    expect(connect.mock.calls.map(([port]) => port)).toEqual([27184, 27185]);
    expect(events).toContainEqual({ type: "status", status: "starting" });
    expect(events).toContainEqual({ type: "status", status: "running" });
    expect(events).toContainEqual({ type: "config", codec: "avc1.640028", width: 1920, height: 1080 });
    expect(events.some((event) => event.type === "frame" && event.key && event.pts === 33_333)).toBe(true);
    expect(controlWritten).toEqual([]);
    session.stop();
    expect(events.at(-1)).toEqual({ type: "status", status: "stopped" });
  });

  it("opens both sockets once the phone listens, before any video, and none earlier", async () => {
    const { session, connect, output, events } = setup({ emptyVideo: true, silent: true });
    const started = session.start();
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(connect).not.toHaveBeenCalled();
    output.write("Ghosthands pro cam");
    output.write("era listening\n");
    await started;
    await flush();
    // The phone sends no video before the control socket is open too.
    expect(connect.mock.calls.map(([port]) => port)).toEqual([27184, 27185]);
    expect(events.some((event) => event.type === "status" && event.status === "error")).toBe(false);
    session.stop();
  });

  it("parses the video wire split at every byte", async () => {
    const { session, events, video } = setup({ emptyVideo: true });
    const started = session.start();
    const stream = Buffer.concat([CONFIG, KEY]);
    video.push(stream.subarray(0, 1));
    await flush();
    for (const byte of stream.subarray(1)) {
      video.push(Buffer.from([byte]));
      await flush();
    }
    await started;
    await flush();
    expect(events).toContainEqual({ type: "config", codec: "avc1.640028", width: 1920, height: 1080 });
    expect(events.some((event) => event.type === "frame" && event.key && event.pts === 33_333)).toBe(true);
  });

  it("emits measured values and answers change commands with what is set", async () => {
    const { session, events, control, controlWritten } = setup();
    await session.start();
    await flush();
    control.push(
      jsonFrame({
        event: "measured",
        measured: { lens: "0", iso: 100, shutterNs: 4_000_000, aperture: 1.85, focus: 2, focusState: "focused", zoom: 1, rotation: 0 },
      }),
    );
    await flush();
    expect(events).toContainEqual({
      type: "measured",
      measured: { lens: "0", iso: 100, shutterNs: 4_000_000, aperture: 1.85, focus: 2, focusState: "focused", zoom: 1, rotation: 0 },
    });

    const changed = session.change({ iso: 200 });
    const written = controlWritten[0] ?? Buffer.alloc(0);
    const command = JSON.parse(written.subarray(5).toString("utf8")) as { id: number; do: string; change: unknown };
    expect(command).toMatchObject({ id: 1, do: "set", change: { iso: 200 } });
    const settings = { ...DEFAULT_PRO_SETTINGS, iso: 200, width: 3840, height: 2160 };
    control.push(jsonFrame({ id: command.id, ok: true, settings }));
    expect(await changed).toEqual(settings);
    expect(session.latestConfig()).toBeDefined();
  });

  it("rejects a refused command with the phone's plain error text", async () => {
    const { session, control, controlWritten } = setup();
    await session.start();
    await flush();
    const changed = session.change({ lens: "9" });
    const id = (JSON.parse((controlWritten[0] ?? Buffer.alloc(0)).subarray(5).toString("utf8")) as { id: number }).id;
    control.push(jsonFrame({ id, ok: false, error: "This lens is in use by another app." }));
    await expect(changed).rejects.toThrow("This lens is in use by another app.");
  });

  it("times out a setting after 5 s and a photo after 60 s", async () => {
    vi.useFakeTimers();
    try {
      const { session, control, controlWritten } = setup();
      await session.start();
      await flush();
      const changed = session.change({ iso: 100 });
      const rejected = changed.then(
        () => undefined,
        (error: unknown) => (error instanceof Error ? error.message : String(error)),
      );
      await vi.advanceTimersByTimeAsync(5_000);
      expect(await rejected).toContain("did not answer the setting in time");

      const photo = session.photo(photoRequestSchema.parse({}));
      const photoRejected = photo.then(
        () => undefined,
        (error: unknown) => (error instanceof Error ? error.message : String(error)),
      );
      const id = (JSON.parse((controlWritten.at(-1) ?? Buffer.alloc(0)).subarray(5).toString("utf8")) as { id: number }).id;
      control.push(
        jsonFrame({
          event: "photo",
          id,
          index: 0,
          of: 1,
          photo: { format: "jpeg", width: 10, height: 10, iso: 100, shutterNs: 4_000_000, aperture: 1.8, equivalentMm: 24, ev: 0, bytes: 3 },
        }),
      );
      control.push(pictureFrame(Uint8Array.from([1, 2, 3])));
      await vi.advanceTimersByTimeAsync(59_999);
      expect(await Promise.race([photoRejected, Promise.resolve("pending")])).toBe("pending");
      await vi.advanceTimersByTimeAsync(1);
      expect(await photoRejected).toContain("did not take the picture in time");
    } finally {
      vi.useRealTimers();
    }
  });

  it("gives bursts, brackets and RAW photos more time", () => {
    const single = proPhotoTimeoutMs(photoRequestSchema.parse({}));
    const burst = proPhotoTimeoutMs(photoRequestSchema.parse({ count: 10 }));
    const raw = proPhotoTimeoutMs(photoRequestSchema.parse({ format: "raw" }));
    const rawBurst = proPhotoTimeoutMs(photoRequestSchema.parse({ format: "both", count: 10 }));
    const bracket = proPhotoTimeoutMs(photoRequestSchema.parse({ bracket: [-2, 0, 2] }));
    const rawBracket = proPhotoTimeoutMs(photoRequestSchema.parse({ format: "raw", bracket: [-3, -1, 1, 3] }));
    expect(single).toBe(PRO_PHOTO_TIMEOUT_MS);
    expect(burst).toBeGreaterThan(single);
    expect(raw).toBeGreaterThan(single);
    expect(rawBurst).toBeGreaterThan(burst);
    expect(rawBurst).toBeGreaterThan(raw);
    expect(bracket).toBeGreaterThan(single);
    expect(rawBracket).toBeGreaterThan(bracket);
    expect(rawBracket).toBeGreaterThan(raw);
  });

  it("handles measured values and changes while a photo is still coming", async () => {
    const { session, events, control, controlWritten } = setup();
    await session.start();
    await flush();
    const photo = session.photo(photoRequestSchema.parse({ format: "raw", count: 2 }));
    const photoCommand = JSON.parse((controlWritten[0] ?? Buffer.alloc(0)).subarray(5).toString("utf8")) as { id: number };
    control.push(
      jsonFrame({
        event: "measured",
        measured: { lens: "0", iso: 200, shutterNs: 4_000_000, aperture: 1.85, focus: 2, focusState: "focused", zoom: 1, rotation: 0 },
      }),
    );
    await flush();
    expect(events.some((event) => event.type === "measured" && event.measured.iso === 200)).toBe(true);

    const changed = session.change({ iso: 400 });
    const setCommand = JSON.parse((controlWritten[1] ?? Buffer.alloc(0)).subarray(5).toString("utf8")) as { id: number; do: string };
    expect(setCommand.do).toBe("set");
    const settings = { ...DEFAULT_PRO_SETTINGS, iso: 400 };
    control.push(jsonFrame({ id: setCommand.id, ok: true, settings }));
    expect(await changed).toEqual(settings);

    const taken = {
      format: "raw",
      width: 4080,
      height: 3072,
      iso: 400,
      shutterNs: 4_000_000,
      aperture: 1.85,
      equivalentMm: 24,
      ev: 0,
      bytes: 3,
    };
    control.push(jsonFrame({ event: "photo", id: photoCommand.id, index: 0, of: 2, photo: taken }));
    control.push(pictureFrame(Uint8Array.from([7, 8, 9])));
    control.push(jsonFrame({ event: "photo", id: photoCommand.id, index: 1, of: 2, photo: { ...taken, bytes: 2 } }));
    control.push(pictureFrame(Uint8Array.from([4, 5])));
    control.push(jsonFrame({ id: photoCommand.id, ok: true }));
    const pictures = await photo;
    expect(pictures.map((picture) => [...picture.data])).toEqual([[7, 8, 9], [4, 5]]);
  });

  it("gives a change more time while a photo is still coming, and the usual time otherwise", async () => {
    const { session, control, controlWritten } = setup();
    await session.start();
    await flush();
    vi.useFakeTimers();
    try {
      const outcomes: string[] = [];
      const watch = (name: string, work: Promise<unknown>): void =>
        void work.then(() => outcomes.push(`${name} ok`), () => outcomes.push(`${name} late`));
      watch("photo", session.photo(photoRequestSchema.parse({ format: "raw" })));
      watch("change", session.change({ iso: 400 }));
      await vi.advanceTimersByTimeAsync(30_000);
      expect(outcomes).toEqual([]);
      const id = (index: number): number =>
        (JSON.parse((controlWritten[index] ?? Buffer.alloc(0)).subarray(5).toString("utf8")) as { id: number }).id;
      control.push(jsonFrame({ id: id(0), ok: false, error: "No." }));
      control.push(jsonFrame({ id: id(1), ok: true, settings: { ...DEFAULT_PRO_SETTINGS, iso: 400 } }));
      await vi.advanceTimersByTimeAsync(10);
      expect(outcomes.toSorted()).toEqual(["change ok", "photo late"]);
      watch("second", session.change({ iso: 500 }));
      await vi.advanceTimersByTimeAsync(6_000);
      expect(outcomes.at(-1)).toBe("second late");
    } finally {
      vi.useRealTimers();
    }
  });

  it("fails when the pictures stop, but not during a long exposure", async () => {
    vi.useFakeTimers();
    try {
      const { session, events, control, controlWritten, adbCalls } = setup();
      await session.start();
      await flush();
      const failed = (): boolean => events.some((event) => event.type === "status" && event.status === "error");
      const change = session.change({ shutterNs: 10_000_000_000 });
      const id = (JSON.parse((controlWritten[0] ?? Buffer.alloc(0)).subarray(5).toString("utf8")) as { id: number }).id;
      control.push(jsonFrame({ id, ok: true, settings: { ...DEFAULT_PRO_SETTINGS, shutterNs: 10_000_000_000 } }));
      await flush();
      await change;
      await vi.advanceTimersByTimeAsync(PRO_STALL_MS + 5_000);
      expect(failed()).toBe(false);
      await vi.advanceTimersByTimeAsync(20_000);
      expect(failed()).toBe(true);
      const name = adbCalls.flat().find((arg) => arg.startsWith("localabstract:ghosthands_pro_video_"))?.split("_").at(-1);
      expect(adbCalls).toContainEqual(["-s", "SERIAL", "shell", "pkill", "-9", "-f", `'[g]hosthands_pro_video_${name}'`]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("fails when the program connects but never sends a picture", async () => {
    vi.useFakeTimers();
    try {
      const { session, events, video } = setup({ emptyVideo: true });
      const started = session.start();
      video.push(Buffer.from(CONFIG));
      await vi.advanceTimersByTimeAsync(0);
      await started;
      await flush();
      expect(events.some((event) => event.type === "frame")).toBe(false);
      await vi.advanceTimersByTimeAsync(PRO_FIRST_FRAME_TIMEOUT_MS - 1);
      expect(events.some((event) => event.type === "status" && event.status === "error")).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(events).toContainEqual({
        type: "status",
        status: "error",
        message: "The camera program sent no picture in time.",
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("returns a photo with its bytes after the photo event and answer", async () => {
    const { session, control, controlWritten } = setup();
    await session.start();
    await flush();
    const photo = session.photo(photoRequestSchema.parse({}));
    const command = JSON.parse((controlWritten[0] ?? Buffer.alloc(0)).subarray(5).toString("utf8")) as { id: number };
    const taken = {
      format: "jpeg",
      width: 4080,
      height: 3072,
      iso: 100,
      shutterNs: 4_000_000,
      aperture: 1.85,
      equivalentMm: 24,
      ev: 0,
      bytes: 3,
    };
    control.push(jsonFrame({ event: "photo", id: command.id, index: 0, of: 1, photo: taken }));
    control.push(pictureFrame(Uint8Array.from([7, 8, 9])));
    control.push(jsonFrame({ id: command.id, ok: true }));
    const result = await photo;
    expect(result).toHaveLength(1);
    expect(result[0]?.photo).toEqual(taken);
    expect([...(result[0]?.data ?? [])]).toEqual([7, 8, 9]);
  });

  it("fails on a wrong line and rejects waiting commands", async () => {
    const { session, events, control, controlWritten } = setup();
    await session.start();
    await flush();
    const changed = session.change({ iso: 100 });
    const rejected = changed.then(
      () => undefined,
      (error: unknown) => (error instanceof Error ? error.message : String(error)),
    );
    control.push(jsonFrame({ id: "x", ok: true }));
    await flush();
    expect(await rejected).toContain("does not understand");
    expect(events).toContainEqual({
      type: "status",
      status: "error",
      message: "The camera program sent a line Ghosthands does not understand.",
    });
    expect(controlWritten).toHaveLength(1);
  });

  it("runs the sound session as a second scrcpy session and passes its audio through", async () => {
    const { session, events, soundStart, soundStop, soundOptions, emitSound } = setup({ audioSource: "mic", sound: true });
    await session.start();
    await flush();
    expect(soundStart).toHaveBeenCalled();
    expect(soundOptions()?.video).toBe(false);
    emitSound({ type: "audio", pts: 1, pcm: Uint8Array.from([1, 2, 3, 4]) });
    emitSound({ type: "status", status: "error", message: "The microphone is busy." });
    expect(events).toContainEqual({ type: "audio", pts: 1, pcm: Uint8Array.from([1, 2, 3, 4]) });
    expect(events).toContainEqual({ type: "audioError", message: "The microphone is busy." });
    expect(events.some((event) => event.type === "status" && event.status === "error")).toBe(false);
    session.stop();
    expect(soundStop).toHaveBeenCalled();
  });

  it("fails when the dex is missing before starting anything", async () => {
    const { session, events, adbCalls } = setup({ missingDex: true });
    await session.start();
    await flush();
    expect(events).toContainEqual({
      type: "status",
      status: "error",
      message: "The pro camera helper is missing. Build it with pnpm build:dual-camera.",
    });
    expect(adbCalls.some((args) => args.includes("push"))).toBe(false);
  });
});
