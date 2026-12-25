import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { recordingStartSchema } from "../shared/recordings.js";
import { Recordings } from "./recordings.js";

function setup(taken: readonly string[] = []) {
  const written = new Map<string, number[]>();
  const folders = new Set(taken);
  const recordings = new Recordings(
    "videos",
    {
      exists: (path) => folders.has(path),
      createFolder: (path) => void folders.add(path),
      create: (path) => void written.set(path, []),
      append: async (path, data) => {
        await new Promise((resolve) => setTimeout(resolve, data[0] === 1 ? 5 : 0));
        written.get(path)?.push(...data);
      },
    },
    () => new Date(2026, 11, 25, 3, 4, 5),
  );
  return { recordings, written, folders };
}

describe("Recordings", () => {
  it("keeps the pieces of each file in order", async () => {
    const { recordings, written } = setup();
    const id = recordings.start({ name: "Pixel 7 Pro", files: [{ layer: "phone", extension: "mp4" }, { layer: "cursors", extension: "webm" }] });
    void recordings.append(id, "phone", new Uint8Array([1]));
    void recordings.append(id, "cursors", new Uint8Array([9]));
    void recordings.append(id, "phone", new Uint8Array([2]));
    await recordings.stop(id);
    const folder = join("videos", "2026-12-25 03.04.05 Pixel 7 Pro");
    expect(written.get(join(folder, "phone.mp4"))).toEqual([1, 2]);
    expect(written.get(join(folder, "cursors.webm"))).toEqual([9]);
    expect(recordings.newestFolder()).toBe(folder);
    await expect(recordings.append(id, "phone", new Uint8Array([3]))).rejects.toThrow(/not running/);
  });

  it("never leaves its folder and never writes over a recording", () => {
    const { recordings, folders } = setup([join("videos", "2026-12-25 03.04.05 evil")]);
    recordings.start({ name: "../../evil", files: [{ layer: "phone", extension: "mp4" }] });
    expect(folders.has(join("videos", "2026-12-25 03.04.05 evil (2)"))).toBe(true);
  });
});

describe("recordingStartSchema", () => {
  it("accepts known layers only, each once", () => {
    const phone = { layer: "phone", extension: "mp4" };
    expect(recordingStartSchema.safeParse({ name: "", files: [phone] }).success).toBe(true);
    expect(recordingStartSchema.safeParse({ name: "", files: [phone, phone] }).success).toBe(false);
    expect(recordingStartSchema.safeParse({ name: "", files: [{ layer: "../x", extension: "mp4" }] }).success).toBe(false);
    expect(recordingStartSchema.safeParse({ name: "", files: [] }).success).toBe(false);
  });
});
