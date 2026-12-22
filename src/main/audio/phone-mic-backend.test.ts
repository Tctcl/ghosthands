import { PassThrough } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import type { SpawnCommand, SpawnedProcess } from "../camera/process.js";
import { LinuxPhoneMicBackend, WindowsCablePlaybackBackend } from "./phone-mic-backend.js";

const FORMAT = { sampleRate: 48_000, channels: 2, encoding: "s16le" as const };

interface FakeProcess extends SpawnedProcess {
  readonly written: Buffer[];
  readonly kill: ReturnType<typeof vi.fn<() => boolean>>;
  readonly exitListeners: ((code: number | null) => void)[];
  readonly errorListeners: ((error: Error) => void)[];
  exit(code: number | null): void;
  writeStdout(text: string): void;
}

function fakeProcess(): FakeProcess {
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const written: Buffer[] = [];
  stdin.on("data", (chunk: Buffer) => written.push(chunk));
  const exitListeners: ((code: number | null) => void)[] = [];
  const errorListeners: ((error: Error) => void)[] = [];
  const kill = vi.fn<() => boolean>(() => true);
  const process: FakeProcess = {
    stdin,
    stdout,
    stderr: null,
    kill,
    written,
    exitListeners,
    errorListeners,
    once(event: "exit" | "error", listener: ((code: number | null) => void) | ((error: Error) => void)): unknown {
      if (event === "exit") exitListeners.push(listener as (code: number | null) => void);
      else errorListeners.push(listener as (error: Error) => void);
      return process;
    },
    exit(code) {
      for (const listener of exitListeners) listener(code);
    },
    writeStdout(text) {
      stdout.write(text);
    },
  };
  return process;
}

describe("WindowsCablePlaybackBackend", () => {
  it("spawns the audio helper with the CABLE Input endpoint id and streams PCM", async () => {
    const child = fakeProcess();
    const calls: Array<{ command: string; args: readonly string[] }> = [];
    const backend = new WindowsCablePlaybackBackend({
      resolveDeviceId: async () => "{cable-in}",
      helperPath: "C:\\app\\ghosthands-audio-helper.exe",
      exists: (path) => path.endsWith("ghosthands-audio-helper.exe"),
      spawn: (command, args) => {
        calls.push({ command, args });
        return child;
      },
    });
    expect(await backend.available()).toEqual({ available: true, backend: "vb-cable" });
    await backend.start(FORMAT);
    expect(calls).toEqual([
      { command: "C:\\app\\ghosthands-audio-helper.exe", args: ["play", "--device-id", "{cable-in}"] },
    ]);
    backend.pushFrame({ data: new Uint8Array([1, 2, 3, 4]) });
    expect(child.written[0]).toEqual(Buffer.from([1, 2, 3, 4]));
    backend.stop();
    expect(child.kill).toHaveBeenCalled();
    expect(() => backend.pushFrame({ data: new Uint8Array([1]) })).toThrow(/Start/);
  });

  it("reports missing CABLE Input and a missing helper with the guide link", async () => {
    const missingCable = new WindowsCablePlaybackBackend({
      resolveDeviceId: async () => undefined,
      helperPath: "helper.exe",
      exists: () => true,
      spawn: vi.fn<SpawnCommand>(),
    });
    const cable = await missingCable.available();
    expect(cable.available).toBe(false);
    expect(cable.reason).toMatch(/CABLE Input is missing/);
    expect(cable.guideUrl).toContain("camera-and-audio");

    const missingHelper = new WindowsCablePlaybackBackend({
      resolveDeviceId: async () => "{cable-in}",
      helperPath: "C:\\missing\\helper.exe",
      exists: () => false,
      spawn: vi.fn<SpawnCommand>(),
    });
    const helper = await missingHelper.available();
    expect(helper.available).toBe(false);
    expect(helper.reason).toMatch(/audio helper was not found/);
    await expect(missingHelper.start(FORMAT)).rejects.toThrow(/audio helper was not found/);
  });

  it("passes a non-default input rate and channel count to the audio helper", async () => {
    const child = fakeProcess();
    const calls: Array<readonly string[]> = [];
    const backend = new WindowsCablePlaybackBackend({
      resolveDeviceId: async () => "{cable-in}",
      helperPath: "helper.exe",
      exists: () => true,
      spawn: (_command, args) => {
        calls.push([...args]);
        return child;
      },
    });
    await backend.start({ ...FORMAT, sampleRate: 44_100, channels: 1 });
    expect(calls[0]).toEqual(["play", "--device-id", "{cable-in}", "--rate", "44100", "--channels", "1"]);
    await expect(backend.start({ ...FORMAT, channels: 6 })).rejects.toThrow(/mono or stereo/);
  });
});

describe("LinuxPhoneMicBackend", () => {
  it("creates a null sink and remap source named Ghosthands phone mic and unloads both on stop", async () => {
    const spawned: Array<{ command: string; args: readonly string[]; process: FakeProcess }> = [];
    let moduleCounter = 0;
    const env = {
      pathEnv: "/usr/bin",
      exists: (path: string) => ["/usr/bin/pactl", "/usr/bin/pw-cat"].includes(path),
      spawn: (command: string, args: readonly string[]): SpawnedProcess => {
        const process = fakeProcess();
        spawned.push({ command, args: [...args], process });
        if (args[0] === "load-module") {
          const id = String(42 + moduleCounter++);
          setImmediate(() => {
            process.writeStdout(`${id}\n`);
            process.exit(0);
          });
        }
        return process;
      },
    };
    const backend = new LinuxPhoneMicBackend(env);
    expect(await backend.available()).toEqual({ available: true, backend: "pipewire" });
    await backend.start(FORMAT);
    expect(spawned.map((entry) => entry.command)).toEqual([
      "/usr/bin/pactl",
      "/usr/bin/pactl",
      "/usr/bin/pw-cat",
    ]);
    expect(spawned[0]?.args).toEqual([
      "load-module",
      "module-null-sink",
      "sink_name=ghosthands_phone_mic_sink",
      "sink_properties=device.description=Ghosthands phone mic",
    ]);
    expect(spawned[1]?.args).toEqual([
      "load-module",
      "module-remap-source",
      "master=ghosthands_phone_mic_sink.monitor",
      "source_name=ghosthands_phone_mic",
      "source_properties=device.description=Ghosthands phone mic",
    ]);
    expect(spawned[2]?.args).toEqual([
      "--playback",
      "--raw",
      "--format=s16",
      "--rate=48000",
      "--channels=2",
      "--target=ghosthands_phone_mic_sink",
    ]);
    backend.pushFrame({ data: new Uint8Array([9, 8]) });
    expect(spawned[2]?.process.written[0]).toEqual(Buffer.from([9, 8]));
    backend.stop();
    expect(spawned[2]?.process.kill).toHaveBeenCalled();
    const unloads = spawned.filter((entry) => entry.args[0] === "unload-module");
    expect(unloads.map((entry) => entry.args)).toEqual([
      ["unload-module", "43"],
      ["unload-module", "42"],
    ]);
  });

  it("explains missing PipeWire tools", async () => {
    const backend = new LinuxPhoneMicBackend({
      pathEnv: "/usr/bin",
      exists: () => false,
      spawn: vi.fn<SpawnCommand>(),
    });
    const state = await backend.available();
    expect(state.available).toBe(false);
    expect(state.reason).toMatch(/pactl was not found/);
  });

  it("rolls back the sink when the remap source fails", async () => {
    const calls: Array<readonly string[]> = [];
    const backend = new LinuxPhoneMicBackend({
      pathEnv: "/usr/bin",
      exists: (path) => path === "/usr/bin/pactl" || path === "/usr/bin/pacat",
      spawn: (_command, args) => {
        calls.push([...args]);
        const process = fakeProcess();
        if (args[0] === "load-module" && args[1] === "module-null-sink") {
          setImmediate(() => {
            process.writeStdout("7\n");
            process.exit(0);
          });
        } else if (args[0] === "load-module") {
          setImmediate(() => process.exit(1));
        }
        return process;
      },
    });
    await expect(backend.start(FORMAT)).rejects.toThrow(/did not create/);
    expect(calls.some((args) => args[0] === "unload-module" && args[1] === "7")).toBe(true);
  });
});
