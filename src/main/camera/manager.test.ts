import type { Duplex } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import type { CameraEvent, CameraSettings } from "../../shared/camera.js";
import type { AdbRunner, AdbSpawner } from "../adb.js";
import type { CameraSessionEvent, CameraSessionOptions } from "../scrcpy/camera-session.js";
import type { AudioFrame, AudioFormat, AudioSinkBackend, CameraFrame, VideoFormat, VirtualCameraBackend } from "./backend.js";
import { CameraManager, type ManagedCameraSession } from "./manager.js";

const SETTINGS: CameraSettings = {
  serial: "SERIAL1",
  camera: { kind: "facing", facing: "back" },
  width: 1280,
  height: 720,
  fps: 30,
  mic: true,
  phoneSpeaker: false,
};

function setup(options: {
  cameraAvailable?: boolean;
  audioAvailable?: boolean;
  cameraKind?: string;
} = {}) {
  const events: CameraEvent[] = [];
  const pushedFrames: CameraFrame[] = [];
  const pushedAudio: AudioFrame[] = [];
  const startedFormats: VideoFormat[] = [];
  const startedAudioFormats: AudioFormat[] = [];
  const cameraStops = vi.fn<() => void>();
  const audioStops = vi.fn<() => void>();
  const virtualCamera: VirtualCameraBackend = {
    kind: options.cameraKind ?? "v4l2loopback",
    available: async () => ({
      available: options.cameraAvailable ?? true,
      backend: options.cameraKind ?? "v4l2loopback",
    }),
    start: async (format) => {
      startedFormats.push(format);
    },
    pushFrame: (frame) => pushedFrames.push(frame),
    stop: cameraStops,
  };
  const audioSink: AudioSinkBackend = {
    kind: "pipewire",
    available: async () => ({
      available: options.audioAvailable ?? true,
      backend: "pipewire",
    }),
    start: async (format) => {
      startedAudioFormats.push(format);
    },
    pushFrame: (frame) => pushedAudio.push(frame),
    stop: audioStops,
  };
  let emitSession: ((event: CameraSessionEvent) => void) | undefined;
  let sessionOptions: CameraSessionOptions | undefined;
  let sessionStops = 0;
  const sessionStart = vi.fn<() => void>();
  const session: ManagedCameraSession = {
    start: sessionStart,
    stop: () => {
      sessionStops++;
    },
  };
  const runAdb = vi.fn<AdbRunner>(async () =>
    Buffer.from(`Camera 0 information:\n  Camera ID: 0\n  Facing: BACK\n`),
  );
  const manager = new CameraManager({
    runAdb,
    spawnAdb: vi.fn<AdbSpawner>(),
    connect: vi.fn<(port: number) => Duplex>(),
    serverPath: "x",
    serverVersion: "5.1",
    virtualCamera,
    audioSink,
    emit: (event) => events.push(event),
    sessionFactory: (serial, opts, onEvent) => {
      expect(serial).toBe("SERIAL1");
      sessionOptions = opts;
      emitSession = onEvent;
      return session;
    },
  });
  return {
    manager,
    events,
    virtualCamera,
    audioSink,
    pushedFrames,
    pushedAudio,
    startedFormats,
    startedAudioFormats,
    cameraStops,
    audioStops,
    sessionStart,
    sessionOptions: () => sessionOptions,
    emitSession: (event: CameraSessionEvent) => emitSession?.(event),
    sessionStops: () => sessionStops,
    runAdb,
  };
}

describe("CameraManager", () => {
  it("reports backend availability", async () => {
    const { manager } = setup();
    expect(await manager.info()).toEqual({
      virtualCamera: { available: true, backend: "v4l2loopback" },
      virtualMic: { available: true, backend: "pipewire" },
    });
  });

  it("lists phone cameras through adb and parses the dump", async () => {
    const { manager, runAdb } = setup();
    const result = await manager.listCameras("SERIAL1");
    expect(runAdb).toHaveBeenCalledWith(["-s", "SERIAL1", "shell", "dumpsys", "media.camera"], { timeoutMs: 5_000 });
    expect(result).toEqual({
      ok: true,
      cameras: [{ id: "0", facing: "back", label: "Camera 0 (back)" }],
    });
  });

  it("reports an adb error when listing cameras fails", async () => {
    const { manager } = setup();
    const failing = new CameraManager({
      runAdb: async () => {
        throw new Error("adb was not found.");
      },
      spawnAdb: vi.fn<AdbSpawner>(),
      connect: vi.fn<(port: number) => Duplex>(),
      serverPath: "x",
      serverVersion: "5.1",
      virtualCamera: {
        kind: "mf",
        available: async () => ({ available: false, backend: "mf" }),
        start: async () => undefined,
        pushFrame: () => undefined,
        stop: () => undefined,
      },
      audioSink: {
        kind: "vb-cable",
        available: async () => ({ available: false, backend: "vb-cable" }),
        start: async () => undefined,
        pushFrame: () => undefined,
        stop: () => undefined,
      },
      emit: () => undefined,
    });
    expect(await failing.listCameras("SERIAL1")).toEqual({ ok: false, error: "adb was not found." });
    expect(manager).toBeDefined();
  });

  it("starts the session and backends, forwards video and audio, and marks state live", async () => {
    const { manager, events, startedFormats, startedAudioFormats, pushedFrames, pushedAudio, sessionOptions, emitSession, sessionStart } = setup();
    await manager.start(SETTINGS);
    expect(sessionOptions()).toMatchObject({
      camera: SETTINGS.camera,
      width: 1280,
      height: 720,
      fps: 30,
      audioSource: "mic",
    });
    expect(sessionStart).toHaveBeenCalled();
    expect(startedFormats[0]).toMatchObject({ width: 1280, height: 720, fps: 30, pixelFormat: "h264" });
    expect(startedAudioFormats[0]).toEqual({ sampleRate: 48_000, channels: 2, encoding: "s16le" });
    expect(manager.state()).toEqual({ running: true, serial: "SERIAL1", mic: true, phoneSpeaker: false });
    expect(events).toContainEqual({ kind: "state", state: manager.state() });

    emitSession({ type: "config", codec: "avc1.640028", width: 1280, height: 720 });
    emitSession({ type: "frame", key: true, pts: 10, data: new Uint8Array([1, 2]) });
    emitSession({ type: "audio", pts: 20, pcm: new Uint8Array([3, 4]) });
    expect(events).toContainEqual({ kind: "config", codec: "avc1.640028", width: 1280, height: 720 });
    expect(events).toContainEqual({ kind: "frame", key: true, pts: 10, data: new Uint8Array([1, 2]) });
    expect(pushedFrames).toEqual([{ data: new Uint8Array([1, 2]), pts: 10, format: "h264" }]);
    expect(pushedAudio).toEqual([{ data: new Uint8Array([3, 4]), pts: 20 }]);
  });

  it("still previews when backends are unavailable", async () => {
    const { manager, startedFormats, startedAudioFormats, sessionStart } = setup({ cameraAvailable: false, audioAvailable: false });
    await manager.start(SETTINGS);
    expect(sessionStart).toHaveBeenCalled();
    expect(startedFormats).toEqual([]);
    expect(startedAudioFormats).toEqual([]);
  });

  it("stops the session and backends, clearing the live state", async () => {
    const { manager, events, cameraStops, audioStops, sessionStops } = setup();
    await manager.start(SETTINGS);
    manager.stop();
    expect(sessionStops()).toBe(1);
    expect(cameraStops).toHaveBeenCalled();
    expect(audioStops).toHaveBeenCalled();
    expect(manager.state().running).toBe(false);
    expect(events.at(-1)).toEqual({ kind: "status", status: "stopped" });
  });

  it("reports a session error and stops the backends", async () => {
    const { manager, events, emitSession, cameraStops, sessionStart } = setup();
    await manager.start(SETTINGS);
    emitSession({ type: "status", status: "error", message: "The camera is in use." });
    expect(events).toContainEqual({ kind: "status", status: "error", message: "The camera is in use." });
    expect(cameraStops).toHaveBeenCalled();
    expect(sessionStart).toHaveBeenCalled();
    expect(manager.state().running).toBe(false);
  });
});
