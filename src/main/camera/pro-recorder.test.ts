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

function has(data: Uint8Array, text: string): boolean {
  return Buffer.from(data).includes(Buffer.from(text, "ascii"));
}

describe("CameraRecorder", () => {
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
