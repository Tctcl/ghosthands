import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cameraBaseName, uniqueCameraPath, writeUniqueCameraFile, type CameraFileSystem } from "./camera-files.js";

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

describe("camera files", () => {
  it("names photos and videos like the recordings folder does", () => {
    const now = new Date(2026, 11, 30, 14, 30, 12);
    expect(cameraBaseName(now, "Pixel 7 Pro", "5x")).toBe("2026-12-30 14.30.12 Pixel 7 Pro 5x");
    expect(cameraBaseName(now, undefined, "1x")).toBe("2026-12-30 14.30.12 Phone 1x");
  });

  it("never overwrites an existing file", () => {
    const files = memoryFiles();
    const folder = "/videos/Ghosthands/Camera";
    const first = writeUniqueCameraFile(folder, "2026-12-30 14.30.12 Pixel 7 Pro 5x", "jpg", Uint8Array.from([1]), files);
    const second = writeUniqueCameraFile(folder, "2026-12-30 14.30.12 Pixel 7 Pro 5x", "jpg", Uint8Array.from([2]), files);
    const third = writeUniqueCameraFile(folder, "2026-12-30 14.30.12 Pixel 7 Pro 5x", "jpg", Uint8Array.from([3]), files);
    expect([first, second, third]).toEqual([
      join(folder, "2026-12-30 14.30.12 Pixel 7 Pro 5x.jpg"),
      join(folder, "2026-12-30 14.30.12 Pixel 7 Pro 5x (2).jpg"),
      join(folder, "2026-12-30 14.30.12 Pixel 7 Pro 5x (3).jpg"),
    ]);
    expect([...files.written.values()].map((data) => [...data])).toEqual([[1], [2], [3]]);
    expect(uniqueCameraPath(folder, "name", "dng", files.exists)).toBe(join(folder, "name.dng"));
  });
});
