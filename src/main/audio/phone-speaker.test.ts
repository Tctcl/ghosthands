import { PassThrough } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import type { AdbProcess, AdbRunner, AdbSpawner } from "../adb.js";
import {
  PhoneSpeakerService,
  type CaptureProcess,
  type CaptureResolution,
} from "./phone-speaker.js";

interface FakeAdb extends AdbProcess {
  readonly stdout: PassThrough;
  readonly stderr: PassThrough;
  emitExit(code: number | null): void;
}

function fakeAdb(): FakeAdb {
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const exitListeners: ((code: number | null) => void)[] = [];
  const errorListeners: ((error: Error) => void)[] = [];
  const kill = vi.fn<() => boolean>(() => true);
  const process: FakeAdb = {
    stdout,
    stderr,
    kill,
    emitExit(code) {
      for (const listener of exitListeners) listener(code);
    },
    once(event: "exit" | "error", listener: ((code: number | null) => void) | ((error: Error) => void)): unknown {
      if (event === "exit") exitListeners.push(listener as (code: number | null) => void);
      else errorListeners.push(listener as (error: Error) => void);
      return process;
    },
  };
  return process;
}

interface FakeCapture extends CaptureProcess {
  readonly stdout: PassThrough;
  readonly killFn: ReturnType<typeof vi.fn<() => boolean>>;
  emitExit(code: number | null): void;
}

function fakeCapture(): FakeCapture {
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const exitListeners: ((code: number | null) => void)[] = [];
  const errorListeners: ((error: Error) => void)[] = [];
  const killFn = vi.fn<() => boolean>(() => true);
  const process: FakeCapture = {
    stdout,
    stderr,
    kill: killFn,
    killFn,
    emitExit(code) {
      for (const listener of exitListeners) listener(code);
    },
    once(event: "exit" | "error", listener: ((code: number | null) => void) | ((error: Error) => void)): unknown {
      if (event === "exit") exitListeners.push(listener as (code: number | null) => void);
      else errorListeners.push(listener as (error: Error) => void);
      return process;
    },
  };
  return process;
}

function setup(options: {
  dexExists?: boolean;
  capture?: CaptureResolution;
  forwardOutput?: string;
  readyLine?: string;
} = {}) {
  const adbCalls: Array<readonly string[]> = [];
  const runAdb = vi.fn<AdbRunner>(async (args) => {
    adbCalls.push([...args]);
    if (args.includes("forward") && args.includes("tcp:0")) return Buffer.from(options.forwardOutput ?? "43210\n");
    return Buffer.from("");
  });
  const server = fakeAdb();
  const spawnCalls: Array<readonly string[]> = [];
  const spawnAdb = vi.fn<AdbSpawner>((args) => {
    spawnCalls.push([...args]);
    setImmediate(() => server.stdout.write(options.readyLine ?? "Ghosthands phone audio listening on socket\n"));
    return server;
  });
  const socket = new PassThrough();
  const connect = vi.fn<(port: number) => PassThrough>((port) => {
    expect(port).toBe(43_210);
    return socket;
  });
  const capture = fakeCapture();
  const captureResolver = vi.fn<() => Promise<CaptureResolution>>(async () =>
    options.capture ?? { ok: true, spawn: () => capture },
  );
  const removed: Array<{ serial: string; port: number }> = [];
  const log: string[] = [];
  const states: unknown[] = [];
  const service = new PhoneSpeakerService({
    runAdb,
    spawnAdb,
    connect,
    exists: () => options.dexExists ?? true,
    dexPath: "C:\\app\\resources\\phone-audio.dex",
    resolveCapture: captureResolver,
    forwards: {
      add: () => undefined,
      remove: (serial, port) => removed.push({ serial, port }),
    },
    log: (line) => log.push(line),
    onState: (state) => states.push(state),
    readyTimeoutMs: 500,
  });
  return { service, runAdb, adbCalls, spawnAdb, spawnCalls, server, socket, capture, captureResolver, removed, log, states };
}

describe("PhoneSpeakerService", () => {
  it("pushes the dex, starts the Java helper and streams captured PC audio to it", async () => {
    const fixture = setup();
    const state = await fixture.service.start("SERIAL1", "claude-code");
    expect(state).toEqual({ running: true, serial: "SERIAL1", startedBy: "claude-code" });
    expect(fixture.adbCalls[0]).toEqual([
      "-s",
      "SERIAL1",
      "push",
      "C:\\app\\resources\\phone-audio.dex",
      "/data/local/tmp/ghosthands-phone-audio.dex",
    ]);
    expect(fixture.adbCalls[1]).toEqual([
      "-s",
      "SERIAL1",
      "forward",
      "tcp:0",
      expect.stringMatching(/^localabstract:ghosthands_audio_[0-9a-f]{8}$/),
    ]);
    expect(fixture.spawnCalls[0]).toEqual([
      "-s",
      "SERIAL1",
      "shell",
      "CLASSPATH=/data/local/tmp/ghosthands-phone-audio.dex",
      "app_process",
      "/",
      "com.ghosthands.audio.PhoneAudioServer",
      expect.stringMatching(/^ghosthands_audio_[0-9a-f]{8}$/),
    ]);
    const received: Buffer[] = [];
    fixture.socket.on("data", (chunk: Buffer) => received.push(chunk));
    fixture.capture.stdout.write(Buffer.from([1, 2, 3, 4]));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(received[0]).toEqual(Buffer.from([1, 2, 3, 4]));

    const stopped = await fixture.service.stop();
    expect(stopped).toEqual({ running: false });
    expect(fixture.capture.killFn).toHaveBeenCalled();
    expect(fixture.server.kill).toHaveBeenCalled();
    expect(fixture.removed).toHaveLength(1);
    expect(fixture.adbCalls.at(-1)).toContain("--remove");
  });

  it("fails with the documented error when the dex has not been built", async () => {
    const fixture = setup({ dexExists: false });
    await expect(fixture.service.start("SERIAL1")).rejects.toThrow(
      "Phone speaker needs the helper built: run pnpm build:phone-audio",
    );
    expect(fixture.runAdb).not.toHaveBeenCalled();
    expect(fixture.captureResolver).not.toHaveBeenCalled();
  });

  it("reports a missing capture source", async () => {
    const fixture = setup({ capture: { ok: false, error: "parec was not found on PATH." } });
    await expect(fixture.service.start("SERIAL1")).rejects.toThrow(/parec was not found/);
    expect(fixture.runAdb).not.toHaveBeenCalled();
  });

  it("cleans up when the phone helper reports an error before it is ready", async () => {
    const fixture = setup({ readyLine: "Ghosthands phone audio failed: no audio device\n" });
    await expect(fixture.service.start("SERIAL1")).rejects.toThrow(/Ghosthands phone audio failed/);
    expect(fixture.service.state().running).toBe(false);
    expect(fixture.server.kill).toHaveBeenCalled();
    expect(fixture.adbCalls.some((args) => args.includes("--remove"))).toBe(true);
  });

  it("stops and cleans up when the PC capture exits while running", async () => {
    const fixture = setup();
    await fixture.service.start("SERIAL1");
    fixture.capture.emitExit(1);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(fixture.service.state().running).toBe(false);
    expect(fixture.server.kill).toHaveBeenCalled();
  });

  it("refuses a second start while Phone speaker is running", async () => {
    const fixture = setup();
    await fixture.service.start("SERIAL1");
    await expect(fixture.service.start("SERIAL2")).rejects.toThrow(/already running on SERIAL1/);
  });
});
