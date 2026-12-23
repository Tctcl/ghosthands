import { describe, expect, it, vi } from "vitest";
import type { AdbRunner } from "../adb.js";
import {
  listAndroidDir,
  parseAndroidListing,
  pullAndroidPath,
  pushAndroidPath,
  readAndroidFile,
  readAndroidHead,
} from "./android-files.js";

describe("parseAndroidListing", () => {
  it("reads directories (trailing slash) and files, sorted dirs first", () => {
    const output = "DCIM/\nAndroid/\nreadme.txt\nphoto.jpg\n";
    const entries = parseAndroidListing(output, "/sdcard");
    expect(entries).toEqual([
      { name: "Android", path: "/sdcard/Android", kind: "directory" },
      { name: "DCIM", path: "/sdcard/DCIM", kind: "directory" },
      { name: "photo.jpg", path: "/sdcard/photo.jpg", kind: "file" },
      { name: "readme.txt", path: "/sdcard/readme.txt", kind: "file" },
    ]);
  });

  it("skips blank lines and dot entries", () => {
    const entries = parseAndroidListing("./\n../\n\nnotes.md\n", "/sdcard/Docs");
    expect(entries).toEqual([{ name: "notes.md", path: "/sdcard/Docs/notes.md", kind: "file" }]);
  });
});

describe("android adb calls", () => {
  it("lists with ls -1Ap on the device", async () => {
    const run = vi.fn<AdbRunner>().mockResolvedValue(Buffer.from("DCIM/\n"));
    const entries = await listAndroidDir(run, "SER1", "/sdcard");
    expect(run).toHaveBeenCalledWith(["-s", "SER1", "shell", "ls", "-1Ap", "/sdcard"], { timeoutMs: 15_000 });
    expect(entries[0]?.name).toBe("DCIM");
  });

  it("pulls and pushes with argument arrays", async () => {
    const run = vi.fn<AdbRunner>().mockResolvedValue(Buffer.from(""));
    await pullAndroidPath(run, "SER1", "/sdcard/DCIM", "C:/dest");
    expect(run).toHaveBeenCalledWith(["-s", "SER1", "pull", "/sdcard/DCIM", "C:/dest"], { timeoutMs: 600_000 });
    await pushAndroidPath(run, "SER1", "C:/dest/a.txt", "/sdcard/Docs");
    expect(run).toHaveBeenCalledWith(["-s", "SER1", "push", "C:/dest/a.txt", "/sdcard/Docs"], { timeoutMs: 600_000 });
  });

  it("reads a file head and whole file through exec-out", async () => {
    const run = vi.fn<AdbRunner>().mockResolvedValue(Buffer.from("hi"));
    await readAndroidHead(run, "SER1", "/sdcard/a.txt", 8192);
    expect(run).toHaveBeenCalledWith(
      ["-s", "SER1", "exec-out", "head", "-c", "8192", "/sdcard/a.txt"],
      { timeoutMs: 15_000 },
    );
    await readAndroidFile(run, "SER1", "/sdcard/a.png");
    expect(run).toHaveBeenCalledWith(["-s", "SER1", "exec-out", "cat", "/sdcard/a.png"], { timeoutMs: 60_000 });
  });
});
