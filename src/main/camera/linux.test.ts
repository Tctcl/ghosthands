import { PassThrough } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import { LinuxPipeWireAudioBackend, LinuxVirtualCameraBackend, type LinuxAudioEnvironment, type LinuxCameraEnvironment } from "./linux.js";
import type { SpawnedProcess } from "./process.js";

function fakeProcess(onStart?: (process: FakeProcess) => void): FakeProcess {
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const process: FakeProcess = {
    stdin,
    stdout,
    stderr: null,
    kill: vi.fn<() => boolean>(() => true),
    exitListeners: [],
    errorListeners: [],
    written: [],
    once(event: "exit" | "error", listener: ((code: number | null) => void) | ((error: Error) => void)): unknown {
      if (event === "exit") process.exitListeners.push(listener as (code: number | null) => void);
      else process.errorListeners.push(listener as (error: Error) => void);
      return process;
    },
    exit(code) {
      for (const listener of process.exitListeners) listener(code);
    },
    writeStdout(text) {
      stdout.write(text);
    },
  };
  stdin.on("data", (chunk: Buffer) => process.written.push(chunk));
  onStart?.(process);
  return process;
}

interface FakeProcess extends SpawnedProcess {
  readonly exitListeners: ((code: number | null) => void)[];
  readonly errorListeners: ((error: Error) => void)[];
  readonly written: Buffer[];
  exit(code: number | null): void;
  writeStdout(text: string): void;
  kill: ReturnType<typeof vi.fn<() => boolean>>;
}

function cameraEnv(options: { exists?: (path: string) => boolean; moduleLoaded?: boolean; devices?: { index: number; name: string }[]; process?: FakeProcess } = {}) {
  const calls: Array<{ command: string; args: readonly string[] }> = [];
  const child = options.process ?? fakeProcess();
  const env: LinuxCameraEnvironment = {
    pathEnv: "/usr/bin",
    platform: "linux",
    exists: options.exists ?? ((path) => path === "/usr/bin/ffmpeg"),
    isV4l2LoopbackLoaded: () => options.moduleLoaded ?? true,
    listVideoDevices: () => options.devices ?? [{ index: 10, name: "Ghosthands" }],
    spawn: (command, args) => {
      calls.push({ command, args });
      return child;
    },
  };
  return { env, calls, child };
}

describe("LinuxVirtualCameraBackend", () => {
  it("reports availability and spawns ffmpeg with an argument array", async () => {
    const { env, calls, child } = cameraEnv();
    const backend = new LinuxVirtualCameraBackend(env);
    expect(await backend.available()).toEqual({ available: true, backend: "v4l2loopback" });
    const format = { width: 1280, height: 720, fps: 30, pixelFormat: "nv12" as const };
    await backend.start(format);
    expect(calls[0]?.command).toBe("/usr/bin/ffmpeg");
    expect(calls[0]?.args).toContain("/dev/video10");
    expect(calls[0]?.args).toContain("rawvideo");
    backend.pushFrame({ data: new Uint8Array([1, 2, 3]) });
    expect([...(child.written[0] ?? [])]).toEqual([1, 2, 3]);
    backend.stop();
    expect(child.kill).toHaveBeenCalled();
    expect(() => backend.pushFrame({ data: new Uint8Array([1]) })).toThrow(/Start/);
  });

  it("rejects frames in the wrong pixel format", async () => {
    const { env } = cameraEnv();
    const backend = new LinuxVirtualCameraBackend(env);
    await backend.start({ width: 1280, height: 720, fps: 30, pixelFormat: "h264" });
    expect(() => backend.pushFrame({ data: new Uint8Array([1]), format: "nv12" })).toThrow(/expects h264/);
  });

  it("refuses to start when ffmpeg is missing", async () => {
    const { env, calls } = cameraEnv({ exists: () => false });
    const backend = new LinuxVirtualCameraBackend(env);
    await expect(backend.start({ width: 1280, height: 720, fps: 30, pixelFormat: "nv12" })).rejects.toThrow(/ffmpeg/);
    expect(calls).toEqual([]);
  });

  it("feeds the device labelled with the phone's name when several Ghosthands cameras exist", async () => {
    const { env, calls } = cameraEnv({
      devices: [
        { index: 10, name: "Ghosthands Camera (Pixel 7 Pro)" },
        { index: 11, name: "Ghosthands Camera (Pixel 8)" },
      ],
    });
    const backend = new LinuxVirtualCameraBackend(env);
    await backend.start({
      width: 1280,
      height: 720,
      fps: 30,
      pixelFormat: "h264",
      name: "Ghosthands Camera (Pixel 8)",
    });
    expect(calls[0]?.args.at(-1)).toBe("/dev/video11");
  });
});

describe("LinuxPipeWireAudioBackend", () => {
  const format = { sampleRate: 48_000, channels: 2, encoding: "s16le" as const };

  it("streams PCM to pw-cat when it is on PATH", async () => {
    const calls: Array<{ command: string; args: readonly string[] }> = [];
    const child = fakeProcess();
    const env: LinuxAudioEnvironment = {
      pathEnv: "/usr/bin",
      platform: "linux",
      exists: (path) => path === "/usr/bin/pw-cat",
      spawn: (command, args) => {
        calls.push({ command, args });
        return child;
      },
    };
    const backend = new LinuxPipeWireAudioBackend(env);
    expect(await backend.available()).toEqual({ available: true, backend: "pipewire" });
    await backend.start(format);
    expect(calls[0]?.command).toBe("/usr/bin/pw-cat");
    expect(calls[0]?.args).toContain("--playback");
    expect(calls[0]?.args).toContain("--target=ghosthands_mic");
    backend.pushFrame({ data: new Uint8Array([4, 5]) });
    expect([...(child.written[0] ?? [])]).toEqual([4, 5]);
    backend.stop();
    expect(child.kill).toHaveBeenCalled();
  });

  it("creates and unloads a null sink with pactl when pw-cat is missing", async () => {
    const calls: Array<{ command: string; args: readonly string[] }> = [];
    const load = fakeProcess();
    const unload = fakeProcess();
    let spawnCount = 0;
    const env: LinuxAudioEnvironment = {
      pathEnv: "/usr/bin",
      platform: "linux",
      exists: (path) => path === "/usr/bin/pactl",
      spawn: (command, args) => {
        calls.push({ command, args });
        spawnCount++;
        const process = spawnCount === 1 ? load : unload;
        if (spawnCount === 1) {
          setImmediate(() => {
            load.writeStdout("42\n");
            load.exit(0);
          });
        }
        return process;
      },
    };
    const backend = new LinuxPipeWireAudioBackend(env);
    await backend.start(format);
    expect(calls[0]?.command).toBe("/usr/bin/pactl");
    expect(calls[0]?.args).toContain("module-null-sink");
    backend.pushFrame({ data: new Uint8Array([1]) });
    backend.stop();
    expect(calls[1]?.args).toEqual(["unload-module", "42"]);
  });

  it("passes the phone's sink name and audio format to pw-cat", async () => {
    const calls: Array<{ command: string; args: readonly string[] }> = [];
    const child = fakeProcess();
    const env: LinuxAudioEnvironment = {
      pathEnv: "/usr/bin",
      platform: "linux",
      exists: (path) => path === "/usr/bin/pw-cat",
      spawn: (command, args) => {
        calls.push({ command, args });
        return child;
      },
    };
    const backend = new LinuxPipeWireAudioBackend(env);
    await backend.start({
      sampleRate: 44_100,
      channels: 1,
      encoding: "s16le",
      bufferMs: 160,
      name: "Ghosthands Microphone (Pixel 7 Pro)",
    });
    expect(calls[0]?.args).toEqual([
      "--playback",
      "--raw",
      "--format=s16",
      "--rate=44100",
      "--channels=1",
      "--target=ghosthands_mic_pixel_7_pro",
      "--latency=160",
    ]);
    backend.stop();
  });

  it("reports missing PipeWire tools", async () => {
    const env: LinuxAudioEnvironment = {
      pathEnv: "/usr/bin",
      platform: "linux",
      exists: () => false,
      spawn: vi.fn<(command: string, args: readonly string[]) => SpawnedProcess>(),
    };
    const backend = new LinuxPipeWireAudioBackend(env);
    const availability = await backend.available();
    expect(availability.available).toBe(false);
    expect(availability.reason).toMatch(/pw-cat and pactl/);
    await expect(backend.start(format)).rejects.toThrow(/pw-cat and pactl/);
  });
});
