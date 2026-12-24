import { Duplex } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import type { AdbProcess, AdbRunner, AdbSpawner } from "../adb.js";
import type { ForwardTracker } from "../forwards.js";
import { CODEC_RAW } from "./audio.js";
import { CameraSession, type CameraSessionDeps, type CameraSessionEvent } from "./camera-session.js";
import { CODEC_H264 } from "./stream.js";

function u32(n: number): number[] {
  return [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
}

function u64(n: bigint): number[] {
  const out: number[] = [];
  for (let shift = 56n; shift >= 0n; shift -= 8n) out.push(Number((n >> shift) & 0xffn));
  return out;
}

const sps = [0, 0, 0, 1, 0x67, 0x64, 0x00, 0x28];
const handshake = [0, ...Array.from({ length: 64 }, () => 0), ...u32(CODEC_H264)];
const session = [...u32(0x8000_0000), ...u32(1280), ...u32(720)];
const videoConfig = [...u64(1n << 62n), ...u32(sps.length), ...sps];
const keyFrame = [...u64((1n << 61n) | 33_333n), ...u32(2), 0xaa, 0xbb];
const audioHandshake = [...u32(CODEC_RAW)];
const pcm = [1, 0, 2, 0, 3, 0, 4, 0];
const audioPacket = [...u64(21_333n), ...u32(pcm.length), ...pcm];

function fakeSocket(written: Buffer[] = []): Duplex {
  return new Duplex({
    read() {},
    write(chunk: Buffer, _encoding, callback) {
      written.push(chunk);
      callback();
    },
  });
}

function setup(options: { audioSource?: "mic" | "output"; aspectRatio?: string } = {}) {
  const adbCalls: string[][] = [];
  const runAdb = vi.fn<AdbRunner>(async (args) => {
    adbCalls.push([...args]);
    return Buffer.from(args.includes("tcp:0") ? "27183\n" : "");
  });
  const server: AdbProcess = {
    stdout: null,
    stderr: null,
    once: () => server,
    kill: () => true,
  };
  const spawnAdb = vi.fn<AdbSpawner>(() => server);
  let connects = 0;
  let video: Duplex | undefined;
  let audio: Duplex | undefined;
  const connect = vi.fn<(port: number) => Duplex>(() => {
    connects++;
    if (connects === 1) {
      const early = fakeSocket();
      setImmediate(() => early.destroy());
      return early;
    }
    if (connects === 2) {
      video = fakeSocket();
      video.push(Buffer.from([...handshake, ...session, ...videoConfig]));
      return video;
    }
    audio = fakeSocket();
    audio.push(Buffer.from([...audioHandshake, ...audioPacket]));
    return audio;
  });
  const events: CameraSessionEvent[] = [];
  const deps: CameraSessionDeps = {
    runAdb,
    spawnAdb,
    connect,
    serverPath: "/tmp/scrcpy-server",
    serverVersion: "5.1",
    sleep: async () => undefined,
    options: {
      camera: { kind: "facing", facing: "front" },
      width: 1280,
      height: 720,
      fps: 30,
      ...(options.audioSource === undefined ? {} : { audioSource: options.audioSource }),
      ...(options.aspectRatio === undefined ? {} : { aspectRatio: options.aspectRatio }),
    },
  };
  const camera = new CameraSession("SERIAL", deps, (event) => events.push(event));
  return {
    camera,
    events,
    adbCalls,
    spawnAdb,
    pushVideo: (bytes: number[]) => video?.push(Buffer.from(bytes)),
    pushAudio: (bytes: number[]) => audio?.push(Buffer.from(bytes)),
  };
}

describe("CameraSession", () => {
  it("starts a camera session with raw audio and no control socket", async () => {
    const { camera, events, adbCalls, spawnAdb } = setup({ audioSource: "mic" });
    await camera.start();
    expect(adbCalls[0]).toEqual(["-s", "SERIAL", "push", "/tmp/scrcpy-server", "/data/local/tmp/ghosthands-scrcpy-server.jar"]);
    const args = spawnAdb.mock.calls[0]?.[0] ?? [];
    expect(args).toContain("video_source=camera");
    expect(args).toContain("camera_facing=front");
    expect(args).toContain("camera_size=1280x720");
    expect(args).toContain("camera_fps=30");
    expect(args).toContain("control=false");
    expect(args).toContain("audio=true");
    expect(args).toContain("audio_source=mic");
    expect(args).toContain("audio_codec=raw");
    expect(events[0]).toEqual({ type: "status", status: "starting" });
    expect(events).toContainEqual({ type: "status", status: "running" });
    expect(events).toContainEqual({
      type: "config",
      codec: "avc1.640028",
      width: 1280,
      height: 720,
    });
    expect(camera.size()).toEqual({ width: 1280, height: 720 });
    expect(events.some((event) => event.type === "audio" && event.pcm.length === pcm.length)).toBe(true);
  });

  it("uses the phone speaker output and camera aspect ratio when asked", async () => {
    const { camera, spawnAdb } = setup({ audioSource: "output", aspectRatio: "16:9" });
    await camera.start();
    const args = spawnAdb.mock.calls[0]?.[0] ?? [];
    expect(args).toContain("camera_ar=16:9");
    expect(args).not.toContain("camera_size=1280x720");
    expect(args).toContain("audio_source=output");
  });

  it("starts without an audio socket when no audio source is selected", async () => {
    const { camera, spawnAdb, events } = setup();
    await camera.start();
    const args = spawnAdb.mock.calls[0]?.[0] ?? [];
    expect(args).toContain("audio=false");
    expect(events.some((event) => event.type === "audio")).toBe(false);
  });

  it("uses a specific camera id when given", async () => {
    const server: AdbProcess = { stdout: null, stderr: null, once: () => server, kill: () => true };
    const spawn = vi.fn<AdbSpawner>(() => server);
    const cameraSession = new CameraSession(
      "SERIAL",
      {
        runAdb: async (a) => Buffer.from(a.includes("tcp:0") ? "27183\n" : ""),
        spawnAdb: spawn,
        connect: () => {
          const socket = fakeSocket();
          setImmediate(() => socket.destroy());
          return socket;
        },
        serverPath: "x",
        serverVersion: "5.1",
        sleep: async () => undefined,
        options: { camera: { kind: "id", id: "2" }, width: 640, height: 480, fps: 15 },
      },
      () => undefined,
    );
    await cameraSession.start();
    expect(spawn.mock.calls[0]?.[0]).toContain("camera_id=2");
    expect(spawn.mock.calls[0]?.[0]).toContain("camera_size=640x480");
  });

  it("starts audio-only mode without a video socket and reads audio as the first socket", async () => {
    const server: AdbProcess = { stdout: null, stderr: null, once: () => server, kill: () => true };
    const spawnAdb = vi.fn<AdbSpawner>(() => server);
    let attempts = 0;
    let audio: Duplex | undefined;
    const connect = vi.fn<(port: number) => Duplex>(() => {
      attempts++;
      if (attempts === 1) {
        const early = fakeSocket();
        setImmediate(() => early.destroy());
        return early;
      }
      audio = fakeSocket();
      audio.push(Buffer.from([0, ...Array.from({ length: 64 }, () => 0), ...audioHandshake, ...audioPacket]));
      return audio;
    });
    const events: CameraSessionEvent[] = [];
    const camera = new CameraSession(
      "SERIAL",
      {
        runAdb: async (args) => Buffer.from(args.includes("tcp:0") ? "27183\n" : ""),
        spawnAdb,
        connect,
        serverPath: "/tmp/scrcpy-server",
        serverVersion: "5.1",
        sleep: async () => undefined,
        options: {
          video: false,
          camera: { kind: "facing", facing: "back" },
          width: 1280,
          height: 720,
          fps: 30,
          audioSource: "mic",
        },
      },
      (event) => events.push(event),
    );
    await camera.start();
    const args = spawnAdb.mock.calls[0]?.[0] ?? [];
    expect(args).toContain("video=false");
    expect(args).toContain("audio=true");
    expect(args).toContain("audio_source=mic");
    // Not an option of scrcpy-server; the buffer is on the PC side.
    expect(args.some((arg) => arg.startsWith("audio_buffer"))).toBe(false);
    expect(args).not.toContain("video_source=camera");
    expect(events).toContainEqual({ type: "status", status: "running" });
    expect(events.some((event) => event.type === "config")).toBe(false);
    expect(events.some((event) => event.type === "audio" && event.pcm.length === pcm.length)).toBe(true);
    audio?.destroy();
  });

  it("emits video frames and cleans up on stop", async () => {
    const add = vi.fn<(serial: string, port: number) => void>();
    const remove = vi.fn<(serial: string, port: number) => void>();
    const forwards: ForwardTracker = { add, remove };
    const runAdb = vi.fn<AdbRunner>(async (args) => {
      return Buffer.from(args.includes("tcp:0") ? "27183\n" : "");
    });
    const server: AdbProcess = { stdout: null, stderr: null, once: () => server, kill: vi.fn<() => boolean>(() => true) };
    const connect = vi.fn<(port: number) => Duplex>();
    const events: CameraSessionEvent[] = [];
    // Use setup-like socket order.
    let connects = 0;
    let video: Duplex | undefined;
    connect.mockImplementation(() => {
      connects++;
      if (connects === 1) {
        video = fakeSocket();
        video.push(Buffer.from([...handshake, ...session, ...videoConfig]));
        return video;
      }
      return fakeSocket();
    });
    const camera = new CameraSession(
      "SERIAL",
      {
        runAdb,
        spawnAdb: (): AdbProcess => server,
        connect,
        serverPath: "x",
        serverVersion: "5.1",
        options: { camera: { kind: "facing", facing: "back" }, width: 1280, height: 720, fps: 30 },
        forwards,
      },
      (event) => events.push(event),
    );
    await camera.start();
    video?.push(Buffer.from(keyFrame));
    expect(events.some((event) => event.type === "frame" && event.key)).toBe(true);
    camera.stop();
    expect(events.at(-1)).toEqual({ type: "status", status: "stopped" });
    expect(add).toHaveBeenCalledWith("SERIAL", 27183);
    expect(remove).toHaveBeenCalledWith("SERIAL", 27183);
  });
});
