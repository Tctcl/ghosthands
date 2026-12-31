import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseFreezedetect } from "./media.ts";
import { takeSchema } from "./schema.ts";
import {
  startTake,
} from "./take.ts";
import {
  browserPage,
  phoneScreen,
  videoFile,
  windowRecording,
  type AdbProcess,
  type CdpEventLike,
  type CdpPageConnection,
  type ClipResult,
  type FfmpegProcess,
  type MediaTools,
} from "./sources.ts";

const originalTake = process.env["GHOSTHANDS_TAKE"];
const originalRun = process.env["GHOSTHANDS_TAKE_RUN"];
const tempFolders: string[] = [];

function tempDir(prefix = "ghosthands-take-src-"): string {
  const folder = mkdtempSync(join(tmpdir(), prefix));
  tempFolders.push(folder);
  return folder;
}

function setEnv(root: string | undefined, runId = "run-test"): void {
  if (root === undefined) {
    delete process.env["GHOSTHANDS_TAKE"];
    delete process.env["GHOSTHANDS_TAKE_RUN"];
  } else {
    process.env["GHOSTHANDS_TAKE"] = root;
    process.env["GHOSTHANDS_TAKE_RUN"] = runId;
  }
}

afterEach(() => {
  if (originalTake === undefined) delete process.env["GHOSTHANDS_TAKE"];
  else process.env["GHOSTHANDS_TAKE"] = originalTake;
  if (originalRun === undefined) delete process.env["GHOSTHANDS_TAKE_RUN"];
  else process.env["GHOSTHANDS_TAKE_RUN"] = originalRun;
  for (const folder of tempFolders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function jpegOfSize(width: number, height: number): Buffer {
  const bytes = Buffer.alloc(24);
  bytes[0] = 0xff;
  bytes[1] = 0xd8;
  bytes[2] = 0xff;
  bytes[3] = 0xc0;
  bytes.writeUInt16BE(17, 4);
  bytes[6] = 8;
  bytes.writeUInt16BE(height, 7);
  bytes.writeUInt16BE(width, 9);
  bytes[11] = 3;
  bytes[22] = 0xff;
  bytes[23] = 0xd9;
  return bytes;
}

async function waitUntil(check: () => boolean, timeoutMs = 1_500): Promise<void> {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error("Timed out waiting for the fake.");
    await new Promise((resolve) => void setTimeout(resolve, 2));
  }
}

function fakeMedia(seconds = 2.4, idle: [number, number][] = [[0.5, 1.5]]) {
  let encoded: { readonly file: string; readonly seconds: number }[] = [];
  let joined: { readonly files: string[]; readonly output: string } | undefined;
  const tools: MediaTools = {
    probe: async (file) => {
      if (!existsSync(file)) throw new Error(`probe: missing ${file}`);
      return { seconds, idle };
    },
    encodeFrames: async (frames, output) => {
      encoded = frames.map((frame) => ({ file: frame.file, seconds: frame.seconds }));
      writeFileSync(output, Buffer.from("encoded"));
    },
    concat: async (files, output) => {
      joined = { files: [...files], output };
      writeFileSync(output, Buffer.concat(files.map((file) => readFileSync(file))));
    },
  };
  return {
    tools,
    get encoded() {
      return encoded;
    },
    get joined() {
      return joined;
    },
  };
}

class FakeAdbProcess implements AdbProcess {
  private readonly exitListeners: ((code: number | null) => void)[] = [];
  private exited = false;
  private code: number | null = null;

  onExit(listener: (code: number | null) => void): void {
    if (this.exited) listener(this.code);
    else this.exitListeners.push(listener);
  }

  onError(): void {
    // The fake does not fail.
  }

  kill(): boolean {
    this.finish(0);
    return true;
  }

  finish(code: number | null): void {
    if (this.exited) return;
    this.exited = true;
    this.code = code;
    for (const listener of this.exitListeners) listener(code);
  }
}

class FakeFfmpegProcess implements FfmpegProcess {
  readonly input: string[] = [];
  private readonly spawnListeners: (() => void)[] = [];
  private readonly exitListeners: ((code: number | null) => void)[] = [];
  private readonly errorListeners: ((error: Error) => void)[] = [];
  readonly args: readonly string[];

  constructor(args: readonly string[]) {
    this.args = [...args];
  }

  onSpawn(listener: () => void): void {
    this.spawnListeners.push(listener);
    queueMicrotask(() => {
      for (const one of this.spawnListeners.splice(0)) one();
    });
  }

  onExit(listener: (code: number | null) => void): void {
    this.exitListeners.push(listener);
  }

  onError(listener: (error: Error) => void): void {
    this.errorListeners.push(listener);
  }

  onStderr(): void {
    // The fake doesn't need stderr.
  }

  writeInput(text: string): void {
    this.input.push(text);
    if (text.includes("q")) {
      const output = this.args.at(-1);
      if (output !== undefined) writeFileSync(output, Buffer.from("window video"));
      queueMicrotask(() => {
        for (const listener of this.exitListeners) listener(0);
      });
    }
  }

  kill(): boolean {
    for (const listener of this.exitListeners) listener(1);
    return true;
  }

  fail(message: string): void {
    for (const listener of this.errorListeners) listener(new Error(message));
  }
}

describe("idle parsing", () => {
  it("reads freeze intervals from ffmpeg freezedetect and closes one that reaches the end", () => {
    const log = [
      "[Parsed_freezedetect_0 @ 000002] lavfi.freezedetect.freeze_start: 0",
      "[Parsed_freezedetect_0 @ 000002] lavfi.freezedetect.freeze_duration: 1.2",
      "[Parsed_freezedetect_0 @ 000002] lavfi.freezedetect.freeze_end: 1.2",
      "[Parsed_freezedetect_0 @ 000002] lavfi.freezedetect.freeze_start: 2",
      "[Parsed_freezedetect_0 @ 000002] lavfi.freezedetect.freeze_duration: 2.2",
      "[Parsed_freezedetect_0 @ 000002] lavfi.freezedetect.freeze_end: 4.2",
      "[Parsed_freezedetect_0 @ 000002] lavfi.freezedetect.freeze_start: 5.5",
    ].join("\n");
    expect(parseFreezedetect(log, 7)).toEqual([
      [0, 1.2],
      [2, 4.2],
      [5.5, 7],
    ]);
  });

  it("ignores freezes shorter than 0.8 s and reads the duration from ffmpeg's header", () => {
    const log = [
      "  Duration: 00:00:06.50, start: 0.000000, bitrate: 20 kb/s",
      "[freezedetect @ 000001] lavfi.freezedetect.freeze_start: 1",
      "[freezedetect @ 000001] lavfi.freezedetect.freeze_end: 1.5",
      "[freezedetect @ 000001] lavfi.freezedetect.freeze_start: 3",
      "[freezedetect @ 000001] lavfi.freezedetect.freeze_end: 4.1",
    ].join("\n");
    expect(parseFreezedetect(log)).toEqual([[3, 4.1]]);
  });
});

describe("phoneScreen", () => {
  function fakePhone() {
    const root = tempDir();
    const spawned: { readonly args: readonly string[]; readonly proc: FakeAdbProcess; readonly remote: string }[] = [];
    const remoteFiles = new Map<string, Buffer>();
    const pulls: string[][] = [];
    const deletes: string[][] = [];
    const spawnAdb = (args: readonly string[]) => {
      const proc = new FakeAdbProcess();
      const remote = args.at(-1) ?? "";
      const data = Buffer.from(`part-${spawned.length + 1}`);
      remoteFiles.set(remote, data);
      spawned.push({ args: [...args], proc, remote });
      return proc;
    };
    const runAdb = async (args: readonly string[]) => {
      if (args.includes("pull")) {
        const remote = args.at(-2) ?? "";
        const local = args.at(-1) ?? "";
        const data = remoteFiles.get(remote);
        if (data === undefined) throw new Error(`pull: missing remote ${remote}`);
        writeFileSync(local, data);
        pulls.push([...args]);
        return Buffer.alloc(0);
      }
      if (args.includes("rm")) {
        const remote = args.at(-1) ?? "";
        remoteFiles.delete(remote);
        deletes.push([...args]);
        return Buffer.alloc(0);
      }
      if (args.includes("pkill")) {
        const remote = args.at(-1) ?? "";
        spawned.find((entry) => entry.remote === remote)?.proc.finish(0);
        return Buffer.alloc(0);
      }
      throw new Error(`Unexpected adb call: ${args.join(" ")}`);
    };
    return { root, spawned, remoteFiles, pulls, deletes, spawnAdb, runAdb };
  }

  it("records parts, pulls and deletes them, joins them and notes idle", async () => {
    setEnv(tempDir(), "run-phone");
    const phone = fakePhone();
    const media = fakeMedia(7.5, [[1, 2.2]]);
    const worked = tempDir();
    const source = phoneScreen("emulator-5554", {
      adbPath: "adb",
      runAdb: phone.runAdb,
      spawnAdb: phone.spawnAdb,
      partSeconds: 180,
      remoteDir: "/data/local/tmp",
      media: media.tools,
      tempFolder: () => mkdtempSync(join(worked, "phone-")),
      exitWaitMs: 500,
    });
    await source.start();
    expect(phone.spawned).toHaveLength(1);
    const first = phone.spawned[0];
    expect(first?.args.slice(0, 6)).toEqual(["-s", "emulator-5554", "shell", "screenrecord", "--time-limit", "180"]);
    expect(first?.args[6]).toMatch(/^\/data\/local\/tmp\/ghosthands-take-.+\.mp4$/);
    first?.proc.finish(0);
    await waitUntil(() => phone.spawned.length === 2);
    expect(phone.pulls).toHaveLength(1);
    expect(phone.deletes).toHaveLength(1);
    const clip = await source.stop();
    expect(phone.spawned).toHaveLength(2);
    expect(phone.pulls).toHaveLength(2);
    expect(phone.deletes).toHaveLength(2);
    expect(phone.remoteFiles.size).toBe(0);
    expect(phone.spawned.some((entry) => entry.args.includes("devices"))).toBe(false);
    expect(media.joined?.files).toHaveLength(2);
    expect(media.joined?.output).toContain("recording.mp4");
    expect(clip).toMatchObject({ seconds: 7.5, idle: [[1, 2.2]] });
    expect(readFileSync(clip?.file ?? "", "utf8")).toBe("part-1part-2");
    const temp = dirname(clip?.file ?? "");
    clip?.dispose?.();
    expect(existsSync(temp)).toBe(false);
  });

  it("stops one part early without joining", async () => {
    setEnv(tempDir(), "run-phone-early");
    const phone = fakePhone();
    const media = fakeMedia(1.2, []);
    const worked = tempDir();
    const source = phoneScreen("emulator-5554", {
      runAdb: phone.runAdb,
      spawnAdb: phone.spawnAdb,
      media: media.tools,
      tempFolder: () => mkdtempSync(join(worked, "phone-")),
      exitWaitMs: 500,
    });
    await source.start();
    const clip: ClipResult | undefined = await source.stop();
    expect(clip?.seconds).toBe(1.2);
    expect(media.joined).toBeUndefined();
    expect(phone.pulls).toHaveLength(1);
    expect(phone.deletes).toHaveLength(1);
    expect(phone.spawned).toHaveLength(1);
    expect(readFileSync(clip?.file ?? "", "utf8")).toBe("part-1");
    expect(phone.deletes[0]?.slice(0, 5)).toEqual(["-s", "emulator-5554", "shell", "rm", "-f"]);
    clip?.dispose?.();
  });

  it("keeps the serial and temp paths out of take.json", async () => {
    const root = tempDir();
    setEnv(root, "run-phone-take");
    const phone = fakePhone();
    const media = fakeMedia(1.5, []);
    const worked = tempDir();
    const source = phoneScreen("R5CT123456A", {
      runAdb: phone.runAdb,
      spawnAdb: phone.spawnAdb,
      media: media.tools,
      tempFolder: () => mkdtempSync(join(worked, "phone-")),
      exitWaitMs: 500,
    });
    await source.start();
    const clip = await source.stop();
    const take = startTake({ title: "Phone screen", area: "phone", device: "Pixel 7 Pro" });
    if (take.folder === undefined) throw new Error("No take folder.");
    const scene = take.scene("screen", "The phone screen");
    take.clip(scene, clip, { label: "Screen" });
    take.finish();
    const text = readFileSync(join(take.folder, "take.json"), "utf8");
    expect(takeSchema.parse(JSON.parse(text)).scenes[0]?.media[0]).toMatchObject({ seconds: 1.5, label: "Screen" });
    expect(text).not.toContain("R5CT123456A");
    expect(text).not.toContain(worked);
    expect(text).not.toContain(join(worked, "phone-"));
  });

  it("never starts without a serial of its own", () => {
    setEnv(tempDir(), "run-phone-serial");
    const phone = fakePhone();
    for (const bad of ["", "bad serial", "semi;colon", "a".repeat(201)]) {
      expect(() => phoneScreen(bad, { runAdb: phone.runAdb, spawnAdb: phone.spawnAdb })).toThrow(/serial/);
    }
    expect(phone.spawned).toHaveLength(0);
    expect(phone.pulls).toHaveLength(0);
    expect(() => phoneScreen("emulator-5554", { runAdb: phone.runAdb, spawnAdb: phone.spawnAdb })).not.toThrow();
  });

  it("does nothing without GHOSTHANDS_TAKE", async () => {
    setEnv(undefined);
    const phone = fakePhone();
    const source = phoneScreen("emulator-5554", {
      runAdb: async () => {
        throw new Error("adb must not run");
      },
      spawnAdb: () => {
        throw new Error("adb must not run");
      },
    });
    await source.start();
    expect(await source.stop()).toBeUndefined();
    expect(phone.spawned).toHaveLength(0);
  });
});

describe("browserPage", () => {
  it("records screencast frames with their real times and stops cleanly", async () => {
    setEnv(tempDir(), "run-browser");
    const listeners = new Set<(event: CdpEventLike) => void>();
    const sent: { readonly method: string; readonly params: Readonly<Record<string, unknown>>; readonly sessionId: string | undefined }[] = [];
    const cdp: CdpPageConnection = {
      send: async <T,>(method: string, params: Readonly<Record<string, unknown>> = {}, sessionId?: string): Promise<T> => {
        sent.push({ method, params: { ...params }, sessionId });
        if (method === "Target.getTargets") return { targetInfos: [{ targetId: "T1", type: "page" }] } as T;
        if (method === "Target.attachToTarget") return { sessionId: "S1" } as T;
        if (method === "Page.startScreencast") {
          queueMicrotask(() => {
            for (const [index, timestamp] of [
              [0, 10],
              [1, 10.1],
              [2, 10.35],
            ] as const) {
              for (const listener of listeners) {
                listener({
                  method: "Page.screencastFrame",
                  sessionId: "S1",
                  params: {
                    data: Buffer.from([0xff, 0xd8, 0xff, 0xd9]).toString("base64"),
                    metadata: { timestamp },
                    sessionId: 100 + index,
                  },
                });
              }
            }
          });
        }
        return {} as T;
      },
      onEvent: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
    const media = fakeMedia(0.4, [[0.1, 0.3]]);
    const worked = tempDir();
    const source = browserPage(cdp, {
      media: media.tools,
      tempFolder: () => mkdtempSync(join(worked, "browser-")),
      now: () => 0,
      firstFrameMs: 200,
      tailMs: 0,
    });
    await source.start();
    expect(sent.some((entry) => entry.method === "Page.startScreencast")).toBe(true);
    expect(sent.find((entry) => entry.method === "Emulation.setDeviceMetricsOverride")?.params).toEqual({
      width: 1280,
      height: 720,
      deviceScaleFactor: 2,
      mobile: false,
    });
    const clip = await source.stop();
    expect(sent.filter((entry) => entry.method === "Page.screencastFrameAck").map((entry) => entry.params["sessionId"])).toEqual([100, 101, 102]);
    expect(sent.some((entry) => entry.method === "Page.stopScreencast")).toBe(true);
    const clearIndex = sent.findIndex((entry) => entry.method === "Emulation.clearDeviceMetricsOverride");
    const detachIndex = sent.findIndex((entry) => entry.method === "Target.detachFromTarget");
    expect(clearIndex).toBeGreaterThanOrEqual(0);
    expect(clearIndex).toBeLessThan(detachIndex);
    expect(media.encoded).toHaveLength(3);
    expect(media.encoded[0]?.seconds).toBeCloseTo(0.1, 3);
    expect(media.encoded[1]?.seconds).toBeCloseTo(0.25, 3);
    expect(clip).toMatchObject({ seconds: 0.4, idle: [[0.1, 0.3]] });
    const temp = dirname(clip?.file ?? "");
    clip?.dispose?.();
    expect(existsSync(temp)).toBe(false);
  });

  it("falls back to deviceScaleFactor 1 when scale 2 gets no screencast frames", async () => {
    setEnv(tempDir(), "run-browser-fallback");
    const listeners = new Set<(event: CdpEventLike) => void>();
    const sent: { readonly method: string; readonly params: Readonly<Record<string, unknown>> }[] = [];
    let scale = 0;
    const emitFrame = (index: number): void => {
      for (const listener of listeners) {
        listener({
          method: "Page.screencastFrame",
          sessionId: "S1",
          params: { data: Buffer.from([0xff, 0xd8, 0xff, 0xd9]).toString("base64"), metadata: { timestamp: 20 + index / 10 }, sessionId: index },
        });
      }
    };
    const cdp: CdpPageConnection = {
      send: async <T,>(method: string, params: Readonly<Record<string, unknown>> = {}): Promise<T> => {
        sent.push({ method, params: { ...params } });
        if (method === "Target.getTargets") return { targetInfos: [{ targetId: "T1", type: "page" }] } as T;
        if (method === "Target.attachToTarget") return { sessionId: "S1" } as T;
        if (method === "Emulation.setDeviceMetricsOverride") scale = Number(params["deviceScaleFactor"]);
        if (method === "Page.startScreencast" && scale === 1) queueMicrotask(() => emitFrame(0));
        return {} as T;
      },
      onEvent: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
    const media = fakeMedia(0.4, []);
    const worked = tempDir();
    const source = browserPage(cdp, {
      media: media.tools,
      tempFolder: () => mkdtempSync(join(worked, "browser-")),
      now: () => 0,
      firstFrameMs: 30,
      tailMs: 0,
    });
    await source.start();
    expect(sent.filter((entry) => entry.method === "Emulation.setDeviceMetricsOverride").map((entry) => entry.params["deviceScaleFactor"])).toEqual([2, 1]);
    expect(sent.filter((entry) => entry.method === "Page.startScreencast")).toHaveLength(2);
    const clip = await source.stop();
    expect(media.encoded).toHaveLength(1);
    expect(clip?.seconds).toBe(0.4);
    expect(sent.some((entry) => entry.method === "Emulation.clearDeviceMetricsOverride")).toBe(true);
    clip?.dispose?.();
  });

  it("clears the recording viewport and puts back the one that was there", async () => {
    setEnv(tempDir(), "run-browser-restore");
    const listeners = new Set<(event: CdpEventLike) => void>();
    const sent: { readonly method: string; readonly params: Readonly<Record<string, unknown>> }[] = [];
    let viewport = { width: 1280, height: 800, deviceScaleFactor: 1 };
    const cdp: CdpPageConnection = {
      send: async <T,>(method: string, params: Readonly<Record<string, unknown>> = {}): Promise<T> => {
        sent.push({ method, params: { ...params } });
        if (method === "Target.getTargets") return { targetInfos: [{ targetId: "T1", type: "page" }] } as T;
        if (method === "Target.attachToTarget") return { sessionId: "S1" } as T;
        if (method === "Runtime.evaluate") return { result: { value: viewport } } as T;
        if (method === "Emulation.setDeviceMetricsOverride") {
          viewport = {
            width: Number(params["width"]),
            height: Number(params["height"]),
            deviceScaleFactor: Number(params["deviceScaleFactor"]),
          };
        }
        if (method === "Emulation.clearDeviceMetricsOverride") viewport = { width: 1264, height: 649, deviceScaleFactor: 1 };
        if (method === "Page.startScreencast") {
          queueMicrotask(() => {
            for (const listener of listeners) {
              listener({
                method: "Page.screencastFrame",
                sessionId: "S1",
                params: { data: jpegOfSize(2560, 1440).toString("base64"), metadata: { timestamp: 40 }, sessionId: 1 },
              });
            }
          });
        }
        return {} as T;
      },
      onEvent: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
    const media = fakeMedia(0.4, []);
    const worked = tempDir();
    const source = browserPage(cdp, {
      media: media.tools,
      tempFolder: () => mkdtempSync(join(worked, "browser-")),
      now: () => 0,
      firstFrameMs: 100,
      tailMs: 0,
    });
    await source.start();
    expect(viewport).toEqual({ width: 1280, height: 720, deviceScaleFactor: 2 });
    const clip = await source.stop();
    expect(sent.some((entry) => entry.method === "Page.stopScreencast")).toBe(true);
    expect(sent.find((entry) => entry.method === "Emulation.clearDeviceMetricsOverride")).toBeDefined();
    expect(viewport).toEqual({ width: 1280, height: 800, deviceScaleFactor: 1 });
    expect(clip?.seconds).toBe(0.4);
    clip?.dispose?.();
  });

  it("uses deviceScaleFactor 1 when scale 2 does not make the screencast frames bigger", async () => {
    setEnv(tempDir(), "run-browser-small");
    const listeners = new Set<(event: CdpEventLike) => void>();
    const sent: { readonly method: string; readonly params: Readonly<Record<string, unknown>> }[] = [];
    let scale = 0;
    const emit = (bytes: Buffer, index: number): void => {
      for (const listener of listeners) {
        listener({
          method: "Page.screencastFrame",
          sessionId: "S1",
          params: { data: bytes.toString("base64"), metadata: { timestamp: 30 + index / 10 }, sessionId: index },
        });
      }
    };
    const cdp: CdpPageConnection = {
      send: async <T,>(method: string, params: Readonly<Record<string, unknown>> = {}): Promise<T> => {
        sent.push({ method, params: { ...params } });
        if (method === "Target.getTargets") return { targetInfos: [{ targetId: "T1", type: "page" }] } as T;
        if (method === "Target.attachToTarget") return { sessionId: "S1" } as T;
        if (method === "Emulation.setDeviceMetricsOverride") scale = Number(params["deviceScaleFactor"]);
        if (method === "Page.startScreencast") queueMicrotask(() => emit(jpegOfSize(1280, 720), scale));
        return {} as T;
      },
      onEvent: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
    const media = fakeMedia(0.4, []);
    const worked = tempDir();
    const source = browserPage(cdp, {
      media: media.tools,
      tempFolder: () => mkdtempSync(join(worked, "browser-")),
      now: () => 0,
      firstFrameMs: 100,
      tailMs: 0,
    });
    await source.start();
    expect(sent.filter((entry) => entry.method === "Emulation.setDeviceMetricsOverride").map((entry) => entry.params["deviceScaleFactor"])).toEqual([2, 1]);
    expect(sent.filter((entry) => entry.method === "Page.startScreencast")).toHaveLength(2);
    const clip = await source.stop();
    expect(media.encoded).toHaveLength(1);
    expect(clip?.seconds).toBe(0.4);
    expect(sent.some((entry) => entry.method === "Emulation.clearDeviceMetricsOverride")).toBe(true);
    clip?.dispose?.();
  });

  it("keeps recording during the tail after stop() is called", async () => {
    setEnv(tempDir(), "run-browser-tail");
    const listeners = new Set<(event: CdpEventLike) => void>();
    const emit = (index: number, timestamp: number): void => {
      for (const listener of listeners) {
        listener({
          method: "Page.screencastFrame",
          sessionId: "S1",
          params: { data: Buffer.from([0xff, 0xd8, 0xff, 0xd9]).toString("base64"), metadata: { timestamp }, sessionId: index },
        });
      }
    };
    const cdp: CdpPageConnection = {
      send: async <T,>(method: string): Promise<T> => {
        if (method === "Target.getTargets") return { targetInfos: [{ targetId: "T1", type: "page" }] } as T;
        if (method === "Target.attachToTarget") return { sessionId: "S1" } as T;
        if (method === "Page.startScreencast") queueMicrotask(() => emit(0, 30));
        return {} as T;
      },
      onEvent: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
    const media = fakeMedia(0.8, []);
    const worked = tempDir();
    const source = browserPage(cdp, {
      media: media.tools,
      tempFolder: () => mkdtempSync(join(worked, "browser-")),
      now: () => 0,
      tailMs: 80,
    });
    await source.start();
    const stopping = source.stop();
    await new Promise((resolve) => void setTimeout(resolve, 20));
    if (listeners.size > 0) emit(1, 30.1);
    const clip = await stopping;
    expect(media.encoded).toHaveLength(2);
    expect(media.encoded[0]?.seconds).toBeCloseTo(0.1, 3);
    expect(clip?.seconds).toBe(0.8);
    clip?.dispose?.();
  });

  it("does nothing without GHOSTHANDS_TAKE", async () => {
    setEnv(undefined);
    const cdp: CdpPageConnection = {
      send: async () => {
        throw new Error("CDP must not be called");
      },
      onEvent: () => {
        throw new Error("CDP must not be called");
      },
    };
    const source = browserPage(cdp);
    await source.start();
    expect(await source.stop()).toBeUndefined();
  });
});

describe("window", () => {
  it("records one window by its exact title and refuses the whole desktop", async () => {
    setEnv(tempDir(), "run-window");
    expect(() => windowRecording("   ")).toThrow(/title/);
    expect(() => windowRecording("desktop")).toThrow(/whole desktop/);
    expect(() => windowRecording("My Window\nOther")).toThrow(/title/);
    const media = fakeMedia(2, [[0.5, 1.2]]);
    const spawned: FakeFfmpegProcess[] = [];
    const worked = tempDir();
    const source = windowRecording("My Exact Window", {
      platform: "win32",
      spawnFfmpeg: (args) => {
        const proc = new FakeFfmpegProcess(args);
        spawned.push(proc);
        return proc;
      },
      media: media.tools,
      tempFolder: () => mkdtempSync(join(worked, "window-")),
      exitWaitMs: 500,
    });
    await source.start();
    const args = spawned[0]?.args ?? [];
    expect(args).toContain("gdigrab");
    expect(args[args.indexOf("-i") + 1]).toBe("title=My Exact Window");
    expect(args).not.toContain("desktop");
    const clip = await source.stop();
    expect(spawned[0]?.input).toEqual(["q\n"]);
    expect(clip).toMatchObject({ seconds: 2, idle: [[0.5, 1.2]] });
    const temp = dirname(clip?.file ?? "");
    clip?.dispose?.();
    expect(existsSync(temp)).toBe(false);
  });

  it("is only for Windows windows, and does nothing without GHOSTHANDS_TAKE", async () => {
    setEnv(tempDir(), "run-window-linux");
    let spawned = 0;
    const source = windowRecording("Some Window", {
      platform: "linux",
      spawnFfmpeg: () => {
        spawned += 1;
        throw new Error("should not spawn");
      },
    });
    await expect(source.start()).rejects.toThrow(/Windows/);
    expect(spawned).toBe(0);

    setEnv(undefined);
    const nothing = windowRecording("Some Window", {
      spawnFfmpeg: () => {
        throw new Error("should not spawn");
      },
    });
    await nothing.start();
    expect(await nothing.stop()).toBeUndefined();
  });
});

describe("videoFile", () => {
  it("uses an existing recording and leaves it untouched", async () => {
    setEnv(tempDir(), "run-video");
    const folder = tempDir();
    const file = join(folder, "camera.mp4");
    writeFileSync(file, "camera bytes");
    const media = fakeMedia(3.5, [[1, 2]]);
    const source = videoFile(file, { media: media.tools });
    await source.start();
    const clip = await source.stop();
    expect(clip).toMatchObject({ file, seconds: 3.5, idle: [[1, 2]] });
    expect(readFileSync(file, "utf8")).toBe("camera bytes");
    expect(clip?.dispose).toBeUndefined();
  });

  it("fails clearly when the file is missing, and does nothing without GHOSTHANDS_TAKE", async () => {
    setEnv(tempDir(), "run-video-missing");
    const missing = join(tempDir(), "missing.mp4");
    await expect(videoFile(missing).start()).rejects.toThrow(/no file/);

    setEnv(undefined);
    const source = videoFile(missing);
    await source.start();
    expect(await source.stop()).toBeUndefined();
  });
});
