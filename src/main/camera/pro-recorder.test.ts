import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { CameraFileSystem } from "./camera-files.js";
import { CameraRecorder } from "./pro-recorder.js";

const SPS = [0, 0, 0, 1, 0x67, 0x64, 0x00, 0x28, 0xac];
const PPS = [0, 0, 0, 1, 0x68, 0xee, 0x3c, 0x80];
const IDR = [0, 0, 0, 1, 0x65, 0x88, 0x84, 0x21];
const PFRAME = [0, 0, 0, 1, 0x41, 0x9a, 0x22, 0x44];

function memoryFiles(): CameraFileSystem & { readonly written: Map<string, Uint8Array> } {
  const written = new Map<string, Uint8Array>();
  return {
    written,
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
      const previous = written.get(path) ?? new Uint8Array(0);
      const merged = new Uint8Array(previous.length + data.length);
      merged.set(previous);
      merged.set(data, previous.length);
      written.set(path, merged);
    },
  };
}

function openFiles(options: { readonly failWrite?: (writeCount: number, path: string) => boolean } = {}) {
  const written = new Map<string, Uint8Array>();
  const opened: string[] = [];
  const closed: string[] = [];
  let appends = 0;
  let writes = 0;
  const files: CameraFileSystem = {
    exists: (path) => written.has(path),
    createFolder: () => undefined,
    writeNew: () => {
      throw new Error("writeNew should not be used when files can be kept open.");
    },
    append: () => {
      appends += 1;
    },
    open: (path) => {
      if (written.has(path)) {
        const error = new Error("exists") as Error & { code?: string };
        error.code = "EEXIST";
        throw error;
      }
      written.set(path, new Uint8Array(0));
      opened.push(path);
      let isClosed = false;
      return {
        write: (data) => {
          writes += 1;
          if (options.failWrite?.(writes, path) === true) {
            const error = new Error("ENOSPC: no space left on device") as Error & { code?: string };
            error.code = "ENOSPC";
            throw error;
          }
          if (isClosed) throw new Error("write after close");
          const previous = written.get(path) ?? new Uint8Array(0);
          const merged = new Uint8Array(previous.length + data.length);
          merged.set(previous);
          merged.set(data, previous.length);
          written.set(path, merged);
        },
        close: () => {
          if (isClosed) throw new Error("closed twice");
          isClosed = true;
          closed.push(path);
        },
      };
    },
  };
  return {
    files,
    written,
    opened,
    closed,
    appends: () => appends,
    writes: () => writes,
  };
}

function has(data: Uint8Array, text: string): boolean {
  return Buffer.from(data).includes(Buffer.from(text, "ascii"));
}

function trackMatrixOf(data: Uint8Array): number[] {
  const buffer = Buffer.from(data);
  const typeAt = buffer.indexOf("tkhd");
  expect(typeAt).toBeGreaterThan(0);
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const matrixAt = typeAt + 4 + 4 + 20 + 8 + 8;
  return Array.from({ length: 9 }, (_, index) => view.getInt32(matrixAt + index * 4, false));
}

describe("CameraRecorder", () => {
  it("keeps the turn of each part in its own track header", () => {
    const files = memoryFiles();
    const recorder = new CameraRecorder({
      folder: "/videos/Ghosthands/Camera",
      files,
      now: () => new Date(2026, 11, 30, 14, 30, 12),
    });
    recorder.start({ deviceName: "Pixel 7 Pro", lensLabel: "1x", width: 1920, height: 1080, fps: 30, turn: 90 });
    recorder.pushFrame({ key: true, pts: 0, data: Uint8Array.from([...SPS, ...PPS, ...IDR]) });
    recorder.pushFrame({ key: false, pts: 33_333, data: Uint8Array.from(PFRAME) });
    recorder.streamRestarted({ width: 1920, height: 1080, lensLabel: "5x", turn: 180 });
    recorder.pushFrame({ key: true, pts: 1_000_000, data: Uint8Array.from([...SPS, ...PPS, ...IDR]) });
    recorder.pushFrame({ key: false, pts: 1_033_333, data: Uint8Array.from(PFRAME) });
    const paths = recorder.stop();
    expect(paths).toHaveLength(2);
    const one = 0x0001_0000;
    expect(trackMatrixOf(files.written.get(paths[0] ?? "") ?? new Uint8Array())).toEqual([
      0, one, 0, -one, 0, 0, 1080 * one, 0, 0x4000_0000,
    ]);
    expect(trackMatrixOf(files.written.get(paths[1] ?? "") ?? new Uint8Array())).toEqual([
      -one, 0, 0, 0, -one, 0, 1920 * one, 1080 * one, 0x4000_0000,
    ]);
  });

  it("writes fragmented MP4 from the H.264 stream, with sound, and starts a new part on restart", () => {
    const files = memoryFiles();
    const recorder = new CameraRecorder({
      folder: "/videos/Ghosthands/Camera",
      files,
      now: () => new Date(2026, 11, 30, 14, 30, 12),
    });
    recorder.start({
      deviceName: "Pixel 7 Pro",
      lensLabel: "5x",
      width: 1920,
      height: 1080,
      fps: 30,
      audio: { sampleRate: 48_000, channels: 2 },
    });
    // A non-key frame is ignored until the first key frame arrives.
    recorder.pushFrame({ key: false, pts: 900_000, data: Uint8Array.from(PFRAME) });
    expect(files.written.size).toBe(0);
    recorder.pushFrame({ key: true, pts: 1_000_000, data: Uint8Array.from([...SPS, ...PPS, ...IDR]) });
    recorder.pushFrame({ key: false, pts: 1_033_333, data: Uint8Array.from(PFRAME) });
    recorder.pushAudio(Uint8Array.from([1, 0, 2, 0, 3, 0, 4, 0]));
    const firstPath = join("/videos/Ghosthands/Camera", "2026-12-30 14.30.12 Pixel 7 Pro 5x.mp4");
    expect([...files.written.keys()]).toEqual([firstPath]);
    const first = files.written.get(firstPath) ?? new Uint8Array();
    expect(has(first, "ftyp")).toBe(true);
    expect(has(first, "moov")).toBe(true);
    expect(has(first, "avcC")).toBe(true);
    expect(has(first, "ipcm")).toBe(true);
    expect(has(first, "moof")).toBe(true);
    expect(has(first, "mdat")).toBe(true);

    recorder.streamRestarted({ width: 3840, height: 2160, lensLabel: "1x" });
    recorder.pushFrame({ key: true, pts: 2_000_000, data: Uint8Array.from([...SPS, ...PPS, ...IDR]) });
    recorder.pushFrame({ key: false, pts: 2_033_333, data: Uint8Array.from(PFRAME) });
    const stopped = recorder.stop();
    expect(stopped).toHaveLength(2);
    expect(stopped[1]).toBe(join("/videos/Ghosthands/Camera", "2026-12-30 14.30.12 Pixel 7 Pro 1x.mp4"));
    expect(recorder.recording).toBe(false);
  });

  it("fills late or missing sound with silence, so it stays with the video", () => {
    const files = memoryFiles();
    const recorder = new CameraRecorder({ folder: "/c", files, now: () => new Date(2026, 11, 30, 14, 30, 12) });
    recorder.start({ deviceName: "Pixel 7 Pro", lensLabel: "1x", width: 1280, height: 720, fps: 30, audio: { sampleRate: 48_000, channels: 1 } });
    recorder.pushFrame({ key: true, pts: 5_000_000, data: Uint8Array.from([...SPS, ...PPS, ...IDR]) });
    recorder.pushFrame({ key: false, pts: 6_200_000, data: Uint8Array.from(PFRAME) });
    const size = (): number => files.written.values().next().value?.length ?? 0;
    const before = size();
    const sound = new Uint8Array(1_920 * 2).fill(7);
    recorder.pushAudio(sound);
    const withGap = size() - before;
    // 1.2 seconds of 16-bit sound, plus the boxes around it.
    expect(withGap).toBeGreaterThanOrEqual(1.2 * 48_000 * 2);
    expect(withGap).toBeLessThan(1.2 * 48_000 * 2 + 1_000);
    const next = size();
    recorder.pushAudio(sound);
    expect(size() - next).toBeLessThan(sound.length + 500);
    recorder.stop();
  });

  it("keeps one open file per part and closes it on restart and stop", () => {
    const files = openFiles();
    const recorder = new CameraRecorder({
      folder: "/videos/Ghosthands/Camera",
      files: files.files,
      now: () => new Date(2026, 11, 30, 14, 30, 12),
    });
    recorder.start({
      deviceName: "Pixel 7 Pro",
      lensLabel: "1x",
      width: 1920,
      height: 1080,
      fps: 30,
    });
    recorder.pushFrame({ key: true, pts: 0, data: Uint8Array.from([...SPS, ...PPS, ...IDR]) });
    for (let index = 1; index <= 30; index += 1) {
      recorder.pushFrame({ key: false, pts: index * 33_333, data: Uint8Array.from(PFRAME) });
    }
    expect(files.opened).toHaveLength(1);
    expect(files.closed).toEqual([]);
    expect(files.appends()).toBe(0);
    recorder.streamRestarted({ lensLabel: "2x" });
    expect(files.closed).toEqual([files.opened[0]]);
    recorder.pushFrame({ key: true, pts: 2_000_000, data: Uint8Array.from([...SPS, ...PPS, ...IDR]) });
    recorder.pushFrame({ key: false, pts: 2_033_333, data: Uint8Array.from(PFRAME) });
    expect(files.opened).toHaveLength(2);
    const stopped = recorder.stop();
    expect(stopped).toEqual(files.opened);
    expect(files.closed).toEqual(files.opened);
    expect(recorder.recording).toBe(false);
    expect(files.appends()).toBe(0);
  });

  it("stops once with a clear message when a write fails and keeps the parts already written", () => {
    const files = openFiles({ failWrite: (count) => count >= 2 });
    const errors: string[] = [];
    const recorder = new CameraRecorder({
      folder: "/videos/Ghosthands/Camera",
      files: files.files,
      now: () => new Date(2026, 11, 30, 14, 30, 12),
      onError: (message) => errors.push(message),
    });
    recorder.start({
      deviceName: "Pixel 7 Pro",
      lensLabel: "1x",
      width: 1920,
      height: 1080,
      fps: 30,
    });
    recorder.streamRestarted({ lensLabel: "2x" });
    recorder.pushFrame({ key: true, pts: 0, data: Uint8Array.from([...SPS, ...PPS, ...IDR]) });
    recorder.pushFrame({ key: false, pts: 33_333, data: Uint8Array.from(PFRAME) });
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("could not be written");
    expect(errors[0]).toContain("ENOSPC");
    expect(errors[0]).toContain("parts already saved are kept");
    expect(recorder.recording).toBe(false);
    expect(files.closed).toEqual(files.opened);
    const writesAtFailure = files.writes();
    recorder.pushFrame({ key: false, pts: 66_666, data: Uint8Array.from(PFRAME) });
    recorder.pushAudio(Uint8Array.from([1, 0, 2, 0]));
    recorder.streamRestarted({ lensLabel: "5x" });
    expect(errors).toHaveLength(1);
    expect(files.writes()).toBe(writesAtFailure);
    expect(recorder.stop()).toEqual(files.opened);
    expect(files.closed).toEqual(files.opened);
  });

  it("never overwrites an earlier recording of the same second", () => {
    const files = memoryFiles();
    const now = () => new Date(2026, 11, 30, 14, 30, 12);
    const first = new CameraRecorder({ folder: "/c", files, now });
    first.start({ deviceName: "Pixel 7 Pro", lensLabel: "1x", width: 1280, height: 720, fps: 30 });
    first.pushFrame({ key: true, pts: 0, data: Uint8Array.from([...SPS, ...PPS, ...IDR]) });
    first.pushFrame({ key: false, pts: 33_333, data: Uint8Array.from(PFRAME) });
    const one = first.stop();
    const second = new CameraRecorder({ folder: "/c", files, now });
    second.start({ deviceName: "Pixel 7 Pro", lensLabel: "1x", width: 1280, height: 720, fps: 30 });
    second.pushFrame({ key: true, pts: 0, data: Uint8Array.from([...SPS, ...PPS, ...IDR]) });
    second.pushFrame({ key: false, pts: 33_333, data: Uint8Array.from(PFRAME) });
    const two = second.stop();
    expect(one[0]).toBe(join("/c", "2026-12-30 14.30.12 Pixel 7 Pro 1x.mp4"));
    expect(two[0]).toBe(join("/c", "2026-12-30 14.30.12 Pixel 7 Pro 1x (2).mp4"));
  });
});
