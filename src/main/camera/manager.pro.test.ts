import type { Duplex } from "node:stream";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { CameraEvent, CameraModeEvent, CameraSettings } from "../../shared/camera.js";
import {
  DEFAULT_PRO_SETTINGS,
  lensSchema,
  proSettingsSchema,
  type Lens,
  type ProSettings,
} from "../../shared/pro-camera.js";
import type { AdbRunner, AdbSpawner } from "../adb.js";
import type { CameraSessionEvent, CameraSessionOptions } from "../scrcpy/camera-session.js";
import {
  PRO_FIRST_FRAME_TIMEOUT_MS,
  type ManagedProCameraSession,
  type ProCameraSessionDeps,
  type ProCameraSessionEvent,
  type ProPhoto,
} from "../scrcpy/pro-camera-session.js";
import type { CameraFrame, VideoFormat } from "./backend.js";
import type { CameraFileSystem } from "./camera-files.js";
import { CameraFleet } from "./fleet.js";
import { CameraManager, type ManagedCameraSession } from "./manager.js";
import { ProSettingsStore, type ProSettingsFile } from "./pro-settings-store.js";

const MAIN: Lens = lensSchema.parse({
  id: "0",
  facing: "back",
  automatic: true,
  equivalentMm: 24,
  aperture: 1.85,
  zoom: [0.55, 30],
  iso: [48, 1142],
  shutterNs: [26_503, 8_310_343_667],
  ev: { min: -4, max: 4, step: 1 / 6 },
  nearestFocus: 9.5,
  focusPoint: true,
  whiteBalance: ["auto", "daylight"],
  kelvin: true,
  stabilization: ["off", "optical"],
  processing: ["fast", "high"],
  torchLevels: 1,
  raw: true,
  video: [
    { width: 3840, height: 2160, maxFps: 60 },
    { width: 1920, height: 1080, maxFps: 60 },
  ],
  photo: [{ width: 4080, height: 3072 }],
});
const TELE: Lens = { ...MAIN, id: "0:5", automatic: false, equivalentMm: 118, aperture: 3.5 };
const FRONT: Lens = { ...MAIN, id: "1", facing: "front", automatic: true };
const LENSES = [MAIN, TELE, FRONT];

const SPS = [0, 0, 0, 1, 0x67, 0x64, 0x00, 0x28, 0xac];
const PPS = [0, 0, 0, 1, 0x68, 0xee, 0x3c, 0x80];
const IDR = [0, 0, 0, 1, 0x65, 0x88, 0x84, 0x21];
const PFRAME = [0, 0, 0, 1, 0x41, 0x9a, 0x22, 0x44];

function memoryFiles(options: { readonly failAppend?: () => boolean } = {}): CameraFileSystem & {
  readonly written: Map<string, Uint8Array>;
  readonly appends: () => number;
  readonly appendAttempts: () => number;
} {
  const written = new Map<string, Uint8Array>();
  let appends = 0;
  let attempts = 0;
  return {
    written,
    appends: () => appends,
    appendAttempts: () => attempts,
    exists: (path) => written.has(path),
    createFolder: () => undefined,
    writeNew: (path, data) => {
      if (written.has(path)) {
        const error = new Error("exists") as Error & { code?: string };
        error.code = "EEXIST";
        throw error;
      }
      written.set(path, Uint8Array.from(data));
    },
    append: (path, data) => {
      attempts += 1;
      if (options.failAppend?.() === true) {
        const error = new Error("ENOSPC: no space left on device") as Error & { code?: string };
        error.code = "ENOSPC";
        throw error;
      }
      appends += 1;
      const previous = written.get(path) ?? new Uint8Array(0);
      const merged = new Uint8Array(previous.length + data.length);
      merged.set(previous);
      merged.set(data, previous.length);
      written.set(path, merged);
    },
  };
}

function settingsWithPro(pro: CameraSettings["pro"]): CameraSettings {
  return {
    serial: "SERIAL1",
    audioOnly: false,
    camera: { kind: "facing", facing: "back" },
    width: 1280,
    height: 720,
    fps: 30,
    mic: true,
    phoneSpeaker: false,
    audioSampleRate: 48_000,
    audioChannels: 2,
    audioBufferMs: 80,
    ...(pro === undefined ? {} : { pro }),
  };
}

function trackMatrixOf(data: Uint8Array): number[] {
  const typeAt = Buffer.from(data).indexOf("tkhd");
  expect(typeAt).toBeGreaterThan(0);
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const matrixAt = typeAt + 4 + 4 + 20 + 8 + 8;
  return Array.from({ length: 9 }, (_, index) => view.getInt32(matrixAt + index * 4, false));
}

function setup(
  options: {
    failPro?: boolean;
    lensesFail?: boolean;
    lenses?: readonly Lens[];
    photos?: readonly ProPhoto[];
    failAppend?: () => boolean;
    throwProCreate?: boolean;
  } = {},
) {
  const events: CameraModeEvent[] = [];
  const logs: string[] = [];
  const pushedFrames: CameraFrame[] = [];
  const startedFormats: VideoFormat[] = [];
  const stoppedVirtual = vi.fn<() => void>();
  const virtualCamera = {
    kind: "v4l2loopback",
    available: async () => ({ available: true, backend: "v4l2loopback" }),
    start: async (format: VideoFormat) => {
      startedFormats.push(format);
    },
    pushFrame: (frame: CameraFrame) => pushedFrames.push(frame),
    stop: stoppedVirtual,
  };
  const files = memoryFiles(options.failAppend === undefined ? {} : { failAppend: options.failAppend });
  const storeFile: ProSettingsFile & { text: string | undefined } = {
    text: undefined,
    read() {
      return this.text;
    },
    write(text: string) {
      this.text = text;
    },
  };
  const store = new ProSettingsStore(storeFile);
  let emitPro: ((event: ProCameraSessionEvent) => void) | undefined;
  let proDeps: ProCameraSessionDeps | undefined;
  let proSettings: ProSettings = { ...DEFAULT_PRO_SETTINGS };
  let proStops = 0;
  const proSession: ManagedProCameraSession = {
    start: async () => {
      if (options.failPro === true) emitPro?.({ type: "status", status: "error", message: "The phone refused the camera." });
    },
    stop: () => {
      proStops++;
    },
    change: async (change) => {
      proSettings = proSettingsSchema.parse({
        ...proSettings,
        ...Object.fromEntries(Object.entries(change).filter(([, value]) => value !== undefined)),
      });
      return proSettings;
    },
    photo: async () => options.photos ?? [],
    latestConfig: () => Uint8Array.from([...SPS, ...PPS]),
  };
  let emitPlain: ((event: CameraSessionEvent) => void) | undefined;
  let plainOptions: CameraSessionOptions | undefined;
  let plainCreates = 0;
  const plainSession: ManagedCameraSession = { start: () => undefined, stop: () => undefined };
  const runAdb = vi.fn<AdbRunner>(async (args) => Buffer.from(args.includes("getprop") ? "Pixel 7 Pro\n" : ""));
  const resizeCalls: Array<{ maxSide: number; length: number }> = [];
  const manager = new CameraManager({
    runAdb,
    spawnAdb: vi.fn<AdbSpawner>(),
    connect: vi.fn<(port: number) => Duplex>(),
    serverPath: "x",
    serverVersion: "5.1",
    virtualCamera,
    audioSink: {
      kind: "pipewire",
      available: async () => ({ available: false, backend: "pipewire" }),
      start: async () => undefined,
      pushFrame: () => undefined,
      stop: () => undefined,
    },
    emit: (event) => events.push(event),
    log: (line) => logs.push(line),
    sessionFactory: (_serial, opts, onEvent) => {
      plainCreates += 1;
      plainOptions = opts;
      emitPlain = onEvent;
      return plainSession;
    },
    proSessionFactory: (_serial, deps, onEvent) => {
      if (options.throwProCreate === true) throw new Error("The camera program cannot run on this phone.");
      proDeps = deps;
      proSettings = deps.options.settings;
      emitPro = onEvent;
      return proSession;
    },
    proLenses: {
      lenses: async () => {
        if (options.lensesFail === true) throw new Error("The camera program did not print its lens list.");
        return options.lenses ?? LENSES;
      },
      retain: () => undefined,
      forget: () => undefined,
    },
    proStore: store,
    dexPath: "dual-camera.dex",
    exists: () => true,
    cameraFolder: "/videos/Ghosthands/Camera",
    cameraFiles: files,
    resizeJpeg: (jpeg, maxSide) => {
      resizeCalls.push({ maxSide, length: jpeg.length });
      return { jpeg: Uint8Array.from([0xff, 0xd8, 1]), width: 1280, height: 720 };
    },
    now: () => new Date(2026, 11, 30, 14, 30, 12),
  });
  return {
    manager,
    events,
    pushedFrames,
    startedFormats,
    stoppedVirtual,
    files,
    store,
    proSession,
    plainSession,
    proDeps: () => proDeps,
    plainOptions: () => plainOptions,
    emitPro: (event: ProCameraSessionEvent) => emitPro?.(event),
    emitPlain: (event: CameraSessionEvent) => emitPlain?.(event),
    proStops: () => proStops,
    resizeCalls,
    runAdb,
    logs,
    plainCreates: () => plainCreates,
  };
}

describe("CameraManager pro camera", () => {
  it("starts the pro session with remembered settings and emits measured values as their own event", async () => {
    const fixture = setup();
    fixture.store.set("SERIAL1", "0:5", { ...DEFAULT_PRO_SETTINGS, lens: "0:5", iso: 400, shutterNs: 4_000_000 });
    await fixture.manager.start(settingsWithPro({ lens: "0:5", iso: 200 }));
    expect(fixture.proDeps()?.options.settings).toMatchObject({ lens: "0:5", iso: 200, shutterNs: 4_000_000 });
    expect(fixture.proDeps()?.options.facing).toBe("back");
    expect(fixture.manager.state()).toMatchObject({
      running: true,
      serial: "SERIAL1",
      cameraFacing: "back",
      pro: { lenses: LENSES, settings: { lens: "0:5", iso: 200, shutterNs: 4_000_000 } },
    });
    const stateEvents = fixture.events.filter((event) => event.kind === "state").length;
    fixture.emitPro({
      type: "measured",
      measured: { lens: "0:5", iso: 100, shutterNs: 4_000_000, aperture: 3.5, focus: 2, focusState: "focused", zoom: 1, rotation: 0 },
    });
    expect(fixture.events.at(-1)).toEqual({
      kind: "measured",
      measured: { lens: "0:5", iso: 100, shutterNs: 4_000_000, aperture: 3.5, focus: 2, focusState: "focused", zoom: 1, rotation: 0 },
    });
    expect(fixture.events.filter((event) => event.kind === "state").length).toBe(stateEvents);
    expect(fixture.manager.state().pro).toMatchObject({
      measured: { lens: "0:5", iso: 100, shutterNs: 4_000_000, aperture: 3.5, focus: 2, focusState: "focused", zoom: 1, rotation: 0 },
    });
  });

  it("changes settings, remembers them and restarts the virtual camera when the size changes", async () => {
    const fixture = setup();
    await fixture.manager.start(settingsWithPro({ lens: "0:5" }));
    expect(fixture.startedFormats[0]).toMatchObject({ width: 1920, height: 1080 });
    const settings = await fixture.manager.change("SERIAL1", { width: 3840, height: 2160, iso: 320 });
    expect(settings).toMatchObject({ width: 3840, height: 2160, iso: 320 });
    expect(fixture.stoppedVirtual).toHaveBeenCalled();
    expect(fixture.startedFormats.at(-1)).toMatchObject({ width: 3840, height: 2160, pixelFormat: "h264" });
    expect(fixture.store.get("SERIAL1", "0:5")).toMatchObject({ width: 3840, height: 2160, iso: 320 });
    expect(fixture.manager.state().pro).toMatchObject({ settings: { width: 3840, height: 2160, iso: 320 } });
  });

  it("falls back to the plain camera when the phone refuses the pro program before the first picture", async () => {
    const fixture = setup({ failPro: true });
    await fixture.manager.start(settingsWithPro({ lens: "0:5" }));
    expect(fixture.proStops()).toBe(1);
    expect(fixture.plainOptions()).toMatchObject({ camera: { kind: "facing", facing: "back" }, width: 1280, height: 720 });
    expect(fixture.manager.state()).toMatchObject({ running: true, serial: "SERIAL1", pro: false });
    expect(fixture.events.some((event) => event.kind === "status" && event.status === "error")).toBe(false);
    expect(fixture.startedFormats.at(-1)).toMatchObject({ width: 1280, height: 720 });
  });

  it("falls back to the plain camera when the lens list fails", async () => {
    const fixture = setup({ lensesFail: true });
    await fixture.manager.start(settingsWithPro({ lens: "0:5" }));
    expect(fixture.proDeps()).toBeUndefined();
    expect(fixture.manager.state().pro).toBe(false);
    expect(fixture.logs.filter((line) => line.includes("plain camera"))).toHaveLength(1);
    expect(fixture.plainCreates()).toBe(1);
    expect(fixture.events.some((event) => event.kind === "status" && event.status === "error")).toBe(false);
  });

  it("falls back once when the phone reports no lenses", async () => {
    const fixture = setup({ lenses: [] });
    await fixture.manager.start(settingsWithPro({}));
    expect(fixture.manager.state()).toMatchObject({ running: true, pro: false });
    expect(fixture.logs.filter((line) => line.includes("plain camera"))).toHaveLength(1);
    expect(fixture.plainCreates()).toBe(1);
  });

  it("falls back once when the camera program cannot be created", async () => {
    const fixture = setup({ throwProCreate: true });
    await fixture.manager.start(settingsWithPro({}));
    expect(fixture.manager.state()).toMatchObject({ running: true, pro: false });
    expect(fixture.logs.filter((line) => line.includes("plain camera"))).toHaveLength(1);
    expect(fixture.plainCreates()).toBe(1);
  });

  it("falls back once when the program exits before the first picture", async () => {
    const fixture = setup();
    await fixture.manager.start(settingsWithPro({ lens: "0:5" }));
    expect(fixture.manager.state().pro).not.toBe(false);
    fixture.emitPro({ type: "status", status: "error", message: "The camera program stopped (exit code 2)." });
    await Promise.resolve();
    expect(fixture.manager.state()).toMatchObject({ running: true, pro: false });
    expect(fixture.logs.filter((line) => line.includes("plain camera"))).toHaveLength(1);
    expect(fixture.plainCreates()).toBe(1);
    expect(fixture.events.some((event) => event.kind === "status" && event.status === "error")).toBe(false);
  });

  it("starts the pro camera again once when it breaks after the first picture", async () => {
    const fixture = setup();
    await fixture.manager.start(settingsWithPro({ lens: "0:5", iso: 200 }));
    fixture.emitPro({ type: "frame", key: true, pts: 1_000_000, data: Uint8Array.from([...SPS, ...PPS, ...IDR]) });
    await fixture.manager.recordStart("SERIAL1");
    const broken = { type: "status", status: "error", message: "The camera stopped sending pictures." } as const;
    fixture.emitPro(broken);
    expect(fixture.manager.state()).toMatchObject({ running: true, recordError: expect.stringContaining("Recording stopped") });
    await vi.waitFor(() => expect(fixture.logs.some((line) => line.includes("starts again"))).toBe(true));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fixture.manager.state().pro).toMatchObject({ settings: { lens: "0:5", iso: 200 } });
    expect(fixture.plainCreates()).toBe(0);
    expect(fixture.events.some((event) => event.kind === "status" && event.status === "error")).toBe(false);

    fixture.emitPro({ type: "frame", key: true, pts: 1_000_000, data: Uint8Array.from([...SPS, ...PPS, ...IDR]) });
    fixture.emitPro(broken);
    expect(fixture.manager.state().running).toBe(false);
    expect(fixture.events).toContainEqual({ kind: "status", status: "error", message: broken.message });
  });

  it("stays off when the camera is stopped while it starts again", async () => {
    const fixture = setup();
    await fixture.manager.start(settingsWithPro({ lens: "0:5" }));
    fixture.emitPro({ type: "frame", key: true, pts: 1_000_000, data: Uint8Array.from([...SPS, ...PPS, ...IDR]) });
    fixture.emitPro({ type: "status", status: "error", message: "The connection to the camera closed." });
    fixture.manager.stop();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fixture.manager.state().running).toBe(false);
  });

  it("falls back once when the first picture never comes", async () => {
    vi.useFakeTimers();
    try {
      const fixture = setup();
      await fixture.manager.start(settingsWithPro({ lens: "0:5" }));
      expect(fixture.manager.state().pro).not.toBe(false);
      await vi.advanceTimersByTimeAsync(PRO_FIRST_FRAME_TIMEOUT_MS);
      expect(fixture.manager.state()).toMatchObject({ running: true, pro: false });
      expect(fixture.logs.filter((line) => line.includes("plain camera"))).toHaveLength(1);
      expect(fixture.plainCreates()).toBe(1);
      expect(fixture.events.some((event) => event.kind === "status" && event.status === "error")).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("fits a frame rate the lens cannot do at the chosen size", async () => {
    const lens: Lens = {
      ...MAIN,
      video: [
        { width: 3840, height: 2160, maxFps: 60 },
        { width: 1920, height: 1080, maxFps: 29.97 },
      ],
    };
    const fixture = setup({ lenses: [lens] });
    await fixture.manager.start(settingsWithPro({ width: 1920, height: 1080, fps: 60 }));
    expect(fixture.proDeps()?.options.settings).toMatchObject({ width: 1920, height: 1080, fps: 29 });
    await fixture.manager.change("SERIAL1", { width: 1920, height: 1080, fps: 60 });
    expect(fixture.manager.state().pro).toMatchObject({ settings: { width: 1920, height: 1080, fps: 29 } });
  });

  it("lists cameras from lenses first and falls back to the dumpsys parser", async () => {
    const fixture = setup();
    expect(await fixture.manager.listCameras("SERIAL1")).toEqual({
      ok: true,
      cameras: [
        { id: "0", facing: "back", label: "1x main (back)" },
        { id: "0:5", facing: "back", label: "5x tele (back)" },
        { id: "1", facing: "front", label: "1x main (front)" },
      ],
    });
    const failing = setup({ lensesFail: true });
    failing.runAdb.mockImplementation(async (args) =>
      Buffer.from(
        args.includes("dumpsys")
          ? "== Camera HAL device device@1.1/internal/0 (v1.4) static information: ==\n  Facing: Back\n"
          : "",
      ),
    );
    expect(await failing.manager.listCameras("SERIAL1")).toEqual({
      ok: true,
      cameras: [{ id: "0", facing: "back", label: "Camera 0 (back)" }],
    });
  });

  it("saves full photos without overwriting and returns a smaller preview", async () => {
    const photo = {
      format: "jpeg" as const,
      width: 4080,
      height: 3072,
      iso: 100,
      shutterNs: 4_000_000,
      aperture: 1.85,
      equivalentMm: 118,
      ev: 0,
      bytes: 4,
    };
    const raw = { ...photo, format: "raw" as const, bytes: 2 };
    const fixture = setup({
      photos: [
        { photo, data: Uint8Array.from([1, 2, 3, 4]) },
        { photo: raw, data: Uint8Array.from([5, 6]) },
      ],
    });
    await fixture.manager.start(settingsWithPro({ lens: "0:5" }));
    const first = await fixture.manager.photo("SERIAL1", { format: "both", quality: 95, count: 1, flash: false });
    expect(first.files).toEqual([
      join("/videos/Ghosthands/Camera", "2026-12-30 14.30.12 Pixel 7 Pro 5x.jpg"),
      join("/videos/Ghosthands/Camera", "2026-12-30 14.30.12 Pixel 7 Pro 5x.dng"),
    ]);
    expect(first.taken).toEqual([photo, raw]);
    expect(first.preview).toEqual({ jpeg: Uint8Array.from([0xff, 0xd8, 1]), width: 1280, height: 720 });
    expect(fixture.resizeCalls).toEqual([{ maxSide: 1280, length: 4 }]);
    const second = await fixture.manager.photo("SERIAL1", { format: "jpeg", quality: 95, count: 1, flash: false }, 2560);
    expect(second.files[0]).toBe(join("/videos/Ghosthands/Camera", "2026-12-30 14.30.12 Pixel 7 Pro 5x (2).jpg"));
    expect(fixture.resizeCalls.at(-1)).toEqual({ maxSide: 2560, length: 4 });
  });

  it("sends turn changes only when they differ, remembers them per lens, and starts restarted cameras turned", async () => {
    const fixture = setup();
    await fixture.manager.start(settingsWithPro({ lens: "0:5" }));
    const turns = () => fixture.events.filter((event) => event.kind === "turn");
    const states = () => fixture.events.filter((event) => event.kind === "state").length;
    expect(fixture.manager.state().turn).toBe(0);
    expect(turns()).toEqual([]);

    fixture.emitPro({
      type: "measured",
      measured: { lens: "0:5", iso: 100, shutterNs: 4_000_000, aperture: 3.5, focus: 2, focusState: "focused", zoom: 1, rotation: 90 },
    });
    expect(turns()).toEqual([{ kind: "turn", turn: 90 }]);
    expect(fixture.manager.state().turn).toBe(90);
    const afterChange = states();

    fixture.emitPro({
      type: "measured",
      measured: { lens: "0:5", iso: 100, shutterNs: 4_000_000, aperture: 3.5, focus: 2, focusState: "focused", zoom: 1, rotation: 90 },
    });
    expect(turns()).toEqual([{ kind: "turn", turn: 90 }]);
    expect(states()).toBe(afterChange);

    await fixture.manager.change("SERIAL1", { lens: "0" });
    fixture.emitPro({
      type: "measured",
      measured: { lens: "0", iso: 100, shutterNs: 4_000_000, aperture: 1.85, focus: 2, focusState: "focused", zoom: 1, rotation: 270 },
    });
    expect(turns()).toEqual([
      { kind: "turn", turn: 90 },
      { kind: "turn", turn: 270 },
    ]);
    expect(fixture.manager.state().turn).toBe(270);

    await fixture.manager.change("SERIAL1", { lens: "0:5" });
    expect(fixture.manager.state().turn).toBe(90);
    expect(turns().at(-1)).toEqual({ kind: "turn", turn: 90 });

    fixture.manager.stop();
    const beforeRestart = fixture.events.length;
    await fixture.manager.start(settingsWithPro({ lens: "0" }));
    expect(fixture.manager.state().turn).toBe(270);
    expect(fixture.events.slice(beforeRestart)).toContainEqual({ kind: "turn", turn: 270 });
    expect(fixture.events.slice(beforeRestart).some((event) => event.kind === "state" && event.state.turn === 270)).toBe(true);
  });

  it("tells the turn again after a lens change and keeps it for the picked lens, not the one in use", async () => {
    const fixture = setup();
    const measure = (lens: string, rotation: 0 | 90): void =>
      fixture.emitPro({
        type: "measured",
        measured: { lens, iso: 100, shutterNs: 4_000_000, aperture: 1.85, focus: 2, focusState: "focused", zoom: 1, rotation },
      });
    const turns = () => fixture.events.filter((event) => event.kind === "turn").length;
    await fixture.manager.start(settingsWithPro({ lens: "0" }));
    // The automatic camera uses its tele lens right now.
    measure("0:5", 90);
    expect(turns()).toBe(1);
    await fixture.manager.change("SERIAL1", { lens: "1" });
    measure("1", 90);
    expect(turns()).toBe(2);
    fixture.manager.stop();
    await fixture.manager.start(settingsWithPro({ lens: "0" }));
    expect(fixture.manager.state().turn).toBe(90);
  });

  it("records the video and sound into a new file part on a restart setting", async () => {
    const fixture = setup();
    await fixture.manager.start(settingsWithPro({ lens: "0:5" }));
    fixture.emitPro({ type: "config", codec: "avc1.640028", width: 1920, height: 1080 });
    fixture.emitPro({
      type: "frame",
      key: true,
      pts: 1_000_000,
      data: Uint8Array.from([...SPS, ...PPS, ...IDR]),
    });
    const started = await fixture.manager.recordStart("SERIAL1");
    expect(started.folder).toBe("/videos/Ghosthands/Camera");
    fixture.emitPro({ type: "frame", key: true, pts: 1_066_666, data: Uint8Array.from([...SPS, ...PPS, ...IDR]) });
    fixture.emitPro({ type: "frame", key: false, pts: 1_100_000, data: Uint8Array.from(PFRAME) });
    fixture.emitPro({ type: "audio", pts: 1, pcm: Uint8Array.from([1, 0, 2, 0, 3, 0, 4, 0]) });
    await fixture.manager.change("SERIAL1", { width: 3840, height: 2160 });
    fixture.emitPro({ type: "config", codec: "avc1.640028", width: 3840, height: 2160 });
    fixture.emitPro({ type: "frame", key: true, pts: 2_000_000, data: Uint8Array.from([...SPS, ...PPS, ...IDR]) });
    fixture.emitPro({ type: "frame", key: false, pts: 2_033_333, data: Uint8Array.from(PFRAME) });
    const stopped = await fixture.manager.recordStop("SERIAL1");
    expect(stopped.files).toHaveLength(2);
    expect(stopped.files.every((path) => path.endsWith(".mp4"))).toBe(true);
    const firstFile = fixture.files.written.get(stopped.files[0] ?? "") ?? new Uint8Array();
    expect(Buffer.from(firstFile).includes(Buffer.from("ftyp", "ascii"))).toBe(true);
    expect(Buffer.from(firstFile).includes(Buffer.from("ipcm", "ascii"))).toBe(true);
  });

  it("passes the current turn to the recorder at the start of each file part", async () => {
    const fixture = setup();
    await fixture.manager.start(settingsWithPro({ lens: "0:5" }));
    fixture.emitPro({
      type: "measured",
      measured: { lens: "0:5", iso: 100, shutterNs: 4_000_000, aperture: 3.5, focus: 2, focusState: "focused", zoom: 1, rotation: 90 },
    });
    await fixture.manager.recordStart("SERIAL1");
    fixture.emitPro({ type: "frame", key: true, pts: 1_000_000, data: Uint8Array.from([...SPS, ...PPS, ...IDR]) });
    fixture.emitPro({
      type: "measured",
      measured: { lens: "0:5", iso: 100, shutterNs: 4_000_000, aperture: 3.5, focus: 2, focusState: "focused", zoom: 1, rotation: 180 },
    });
    await fixture.manager.change("SERIAL1", { width: 3840, height: 2160 });
    fixture.emitPro({ type: "frame", key: true, pts: 2_000_000, data: Uint8Array.from([...SPS, ...PPS, ...IDR]) });
    const stopped = await fixture.manager.recordStop("SERIAL1");
    expect(stopped.files).toHaveLength(2);
    const one = 0x0001_0000;
    expect(trackMatrixOf(fixture.files.written.get(stopped.files[0] ?? "") ?? new Uint8Array())).toEqual([
      0, one, 0, -one, 0, 0, 1080 * one, 0, 0x4000_0000,
    ]);
    expect(trackMatrixOf(fixture.files.written.get(stopped.files[1] ?? "") ?? new Uint8Array())).toEqual([
      -one, 0, 0, 0, -one, 0, 3840 * one, 2160 * one, 0x4000_0000,
    ]);
  });

  it("sends recording state on start and stop, refuses a second start and keeps each part open", async () => {
    const fixture = setup();
    await fixture.manager.start(settingsWithPro({ lens: "0:5" }));
    fixture.emitPro({ type: "config", codec: "avc1.640028", width: 1920, height: 1080 });
    fixture.emitPro({ type: "frame", key: true, pts: 1_000_000, data: Uint8Array.from([...SPS, ...PPS, ...IDR]) });
    const beforeStart = fixture.events.length;
    await fixture.manager.recordStart("SERIAL1");
    const since = new Date(2026, 11, 30, 14, 30, 12).getTime();
    expect(fixture.manager.state().recording).toEqual({ since });
    const started = fixture.events.slice(beforeStart).filter((event) => event.kind === "state");
    expect(started.at(-1)).toMatchObject({ kind: "state", state: { recording: { since } } });
    await expect(fixture.manager.recordStart("SERIAL1")).rejects.toThrow(/already running/);

    fixture.emitPro({ type: "frame", key: true, pts: 1_066_666, data: Uint8Array.from([...SPS, ...PPS, ...IDR]) });
    fixture.emitPro({ type: "frame", key: false, pts: 1_100_000, data: Uint8Array.from(PFRAME) });
    const beforeStop = fixture.events.length;
    const stopped = await fixture.manager.recordStop("SERIAL1");
    expect(stopped.files).toHaveLength(1);
    expect(fixture.manager.state().recording).toBeUndefined();
    const stopState = fixture.events.slice(beforeStop).filter((event) => event.kind === "state").at(-1);
    expect(stopState?.kind).toBe("state");
    expect(stopState?.kind === "state" ? stopState.state.recording : "missing").toBeUndefined();
  });

  it("drops the recording from state when the camera stops or fails and still returns the files", async () => {
    const stoppedFixture = setup();
    await stoppedFixture.manager.start(settingsWithPro({ lens: "0:5" }));
    stoppedFixture.emitPro({ type: "config", codec: "avc1.640028", width: 1920, height: 1080 });
    stoppedFixture.emitPro({ type: "frame", key: true, pts: 1_000_000, data: Uint8Array.from([...SPS, ...PPS, ...IDR]) });
    await stoppedFixture.manager.recordStart("SERIAL1");
    stoppedFixture.emitPro({ type: "frame", key: true, pts: 1_066_666, data: Uint8Array.from([...SPS, ...PPS, ...IDR]) });
    stoppedFixture.emitPro({ type: "frame", key: false, pts: 1_100_000, data: Uint8Array.from(PFRAME) });
    stoppedFixture.manager.stop();
    expect(stoppedFixture.manager.state().recording).toBeUndefined();
    const stopState = stoppedFixture.events.toReversed().find((event) => event.kind === "state");
    expect(stopState?.kind === "state" ? stopState.state.running : true).toBe(false);
    expect(stopState?.kind === "state" ? stopState.state.recording : "missing").toBeUndefined();
    const stoppedFiles = await stoppedFixture.manager.recordStop("SERIAL1");
    expect(stoppedFiles.files).toHaveLength(1);

    const failedFixture = setup();
    await failedFixture.manager.start(settingsWithPro({ lens: "0:5" }));
    failedFixture.emitPro({ type: "config", codec: "avc1.640028", width: 1920, height: 1080 });
    failedFixture.emitPro({ type: "frame", key: true, pts: 1_000_000, data: Uint8Array.from([...SPS, ...PPS, ...IDR]) });
    await failedFixture.manager.recordStart("SERIAL1");
    failedFixture.emitPro({ type: "frame", key: true, pts: 1_066_666, data: Uint8Array.from([...SPS, ...PPS, ...IDR]) });
    failedFixture.emitPro({ type: "frame", key: false, pts: 1_100_000, data: Uint8Array.from(PFRAME) });
    failedFixture.emitPro({ type: "status", status: "error", message: "The connection to the camera closed." });
    // The camera starts again by itself; the recording doesn't.
    expect(failedFixture.manager.state().running).toBe(true);
    expect(failedFixture.manager.state().recording).toBeUndefined();
    const failedState = failedFixture.events.toReversed().find((event) => event.kind === "state");
    expect(failedState?.kind === "state" ? failedState.state.recording : "missing").toBeUndefined();
    const failedFiles = await failedFixture.manager.recordStop("SERIAL1");
    expect(failedFiles.files).toHaveLength(1);
  });

  it("stops recording once with a visible error when disk writes fail", async () => {
    let fail = false;
    const fixture = setup({ failAppend: () => fail });
    await fixture.manager.start(settingsWithPro({ lens: "0:5" }));
    fixture.emitPro({ type: "config", codec: "avc1.640028", width: 1920, height: 1080 });
    fixture.emitPro({ type: "frame", key: true, pts: 1_000_000, data: Uint8Array.from([...SPS, ...PPS, ...IDR]) });
    await fixture.manager.recordStart("SERIAL1");
    fixture.emitPro({ type: "frame", key: true, pts: 1_066_666, data: Uint8Array.from([...SPS, ...PPS, ...IDR]) });
    fail = true;
    fixture.emitPro({ type: "frame", key: false, pts: 1_100_000, data: Uint8Array.from(PFRAME) });
    expect(fixture.manager.state().recording).toBeUndefined();
    expect(fixture.manager.state().recordError).toContain("could not be written");
    expect(fixture.manager.state().recordError).toContain("ENOSPC");
    const attempts = fixture.files.appendAttempts();
    for (let index = 0; index < 5; index += 1) {
      fixture.emitPro({ type: "frame", key: false, pts: 1_133_333 + index * 33_333, data: Uint8Array.from(PFRAME) });
    }
    expect(fixture.files.appendAttempts()).toBe(attempts);
    expect(fixture.logs.filter((line) => line.includes("recording"))).toHaveLength(0);
    const stopped = await fixture.manager.recordStop("SERIAL1");
    expect(stopped.files).toHaveLength(1);
    expect(fixture.manager.state().recordError).toContain("could not be written");
  });

  it("runs two phones with pro cameras at once and keeps their events apart", async () => {
    const events: CameraEvent[] = [];
    const emitters = new Map<string, (event: ProCameraSessionEvent) => void>();
    const fleet = new CameraFleet({
      runAdb: async (args) => Buffer.from(args.includes("getprop") ? "Pixel 7 Pro\n" : ""),
      spawnAdb: vi.fn<AdbSpawner>(),
      connect: vi.fn<(port: number) => Duplex>(),
      serverPath: "x",
      serverVersion: "5.1",
      virtualCamera: {
        kind: "test",
        available: async () => ({ available: true, backend: "test" }),
        start: async () => undefined,
        pushFrame: () => undefined,
        stop: () => undefined,
      },
      audioSink: {
        kind: "test",
        available: async () => ({ available: false, backend: "test" }),
        start: async () => undefined,
        pushFrame: () => undefined,
        stop: () => undefined,
      },
      emit: (event) => events.push(event),
      proLenses: {
        lenses: async () => LENSES,
        retain: () => undefined,
        forget: () => undefined,
      },
      dexPath: "dual-camera.dex",
      exists: () => true,
      proSessionFactory: (serial, deps, onEvent) => {
        emitters.set(serial, onEvent);
        return {
          start: async () => undefined,
          stop: () => undefined,
          change: async () => deps.options.settings,
          photo: async () => [],
          latestConfig: () => undefined,
        };
      },
    });
    await fleet.start({ ...settingsWithPro({ lens: "0:5" }), serial: "A" });
    await fleet.start({ ...settingsWithPro({ lens: "0" }), serial: "B" });
    expect(fleet.states().map((state) => [state.serial, state.pro !== false && state.pro !== undefined ? state.pro.settings.lens : undefined])).toEqual([
      ["A", "0:5"],
      ["B", "0"],
    ]);
    emitters.get("A")?.({
      type: "measured",
      measured: { lens: "0:5", iso: 100, shutterNs: 4_000_000, aperture: 3.5, focus: 2, focusState: "focused", zoom: 1, rotation: 0 },
    });
    expect(events.filter((event) => event.kind === "measured").map((event) => event.serial)).toEqual(["A"]);
    fleet.stop("A");
    expect(fleet.states().map((state) => state.serial)).toEqual(["B"]);
  });

  it("refuses manual settings and photos on the plain camera", async () => {
    const fixture = setup();
    await fixture.manager.start(settingsWithPro({ lens: "0:5" }));
    fixture.emitPro({ type: "status", status: "error", message: "closed" });
    await expect(fixture.manager.change("SERIAL1", { iso: 100 })).rejects.toThrow(/plain camera/);
    await expect(fixture.manager.photo("SERIAL1", { format: "jpeg", quality: 95, count: 1, flash: false })).rejects.toThrow(/plain camera/);
  });
});
