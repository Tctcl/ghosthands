import { describe, expect, it, vi } from "vitest";
import type { AdbRunner } from "../adb.js";
import {
  listAndroidDir,
  parseAndroidListing,
  pullAndroidPath,
  pushAndroidPath,
  quoteForDeviceShell,
  readAndroidFile,
  readAndroidHead,
  removeAndroidFile,
} from "./android-files.js";

describe("parseAndroidListing", () => {
  it("reads folders and files with sizes and spaces in names, sorted dirs first", () => {
    const output = [
      "total 79",
      "drwxrws---  6 u0_a238  media_rw  3452 2026-10-27 09:35 DCIM/",
      "drwxrws--x  5 media_rw media_rw  3452 2024-12-31 10:53 Android/",
      "-rw-rw----  1 u0_a238  media_rw    12 2026-10-27 09:35 read me.txt",
      "-rw-rw----  1 u0_a238  media_rw 53248 2026-10-27 09:35 photo.jpg",
      "",
    ].join("\n");
    expect(parseAndroidListing(output, "/sdcard")).toEqual([
      { name: "Android", path: "/sdcard/Android", kind: "directory", modified: "2024-12-31 10:53" },
      { name: "DCIM", path: "/sdcard/DCIM", kind: "directory", modified: "2026-10-27 09:35" },
      { name: "photo.jpg", path: "/sdcard/photo.jpg", kind: "file", size: 53248, modified: "2026-10-27 09:35" },
      { name: "read me.txt", path: "/sdcard/read me.txt", kind: "file", size: 12, modified: "2026-10-27 09:35" },
    ]);
  });

  it("skips the total and blank lines, and drops a symlink's target", () => {
    const output = "total 0\n\nlrwxrwxrwx 1 root root 21 2026-10-27 09:35 notes.md -> /sdcard/a.md\n";
    expect(parseAndroidListing(output, "/sdcard/Docs")).toEqual([
      { name: "notes.md", path: "/sdcard/Docs/notes.md", kind: "file", modified: "2026-10-27 09:35" },
    ]);
  });
});

describe("quoteForDeviceShell", () => {
  it("keeps spaces, quotes and shell characters inside one argument", () => {
    expect(quoteForDeviceShell("/sdcard/My Files")).toBe("'/sdcard/My Files'");
    expect(quoteForDeviceShell("/sdcard/a; $(reboot)")).toBe("'/sdcard/a; $(reboot)'");
    expect(quoteForDeviceShell("/sdcard/it's")).toBe(String.raw`'/sdcard/it'\''s'`);
  });
});

describe("android adb calls", () => {
  it("lists with ls -lAp and a quoted path", async () => {
    const run = vi.fn<AdbRunner>().mockResolvedValue(Buffer.from("drwxrws--- 6 u0_a238 media_rw 3452 2026-10-27 09:35 DCIM/\n"));
    const entries = await listAndroidDir(run, "SER1", "/sdcard/My Files");
    expect(run).toHaveBeenCalledWith(["-s", "SER1", "shell", "ls", "-lAp", "'/sdcard/My Files/'"], { timeoutMs: 15_000 });
    expect(entries[0]?.name).toBe("DCIM");
  });

  it("pulls and pushes with argument arrays", async () => {
    const run = vi.fn<AdbRunner>().mockResolvedValue(Buffer.from(""));
    await pullAndroidPath(run, "SER1", "/sdcard/DCIM", "C:/dest");
    expect(run).toHaveBeenCalledWith(["-s", "SER1", "pull", "/sdcard/DCIM", "C:/dest"], { timeoutMs: 600_000 });
    await pushAndroidPath(run, "SER1", "C:/dest/a.txt", "/sdcard/Docs");
    expect(run).toHaveBeenCalledWith(["-s", "SER1", "push", "C:/dest/a.txt", "/sdcard/Docs"], { timeoutMs: 600_000 });
    await removeAndroidFile(run, "SER1", "/sdcard/a b'c.txt");
    expect(run).toHaveBeenCalledWith(
      ["-s", "SER1", "shell", "rm", "-f", String.raw`'/sdcard/a b'\''c.txt'`],
      { timeoutMs: 15_000 },
    );
  });

  it("reads a file head and whole file through exec-out", async () => {
    const run = vi.fn<AdbRunner>().mockResolvedValue(Buffer.from("hi"));
    await readAndroidHead(run, "SER1", "/sdcard/a.txt", 8192);
    expect(run).toHaveBeenCalledWith(
      ["-s", "SER1", "exec-out", "head", "-c", "8192", "'/sdcard/a.txt'"],
      { timeoutMs: 15_000 },
    );
    await readAndroidFile(run, "SER1", "/sdcard/a.png");
    expect(run).toHaveBeenCalledWith(["-s", "SER1", "exec-out", "cat", "'/sdcard/a.png'"], { timeoutMs: 60_000 });
  });
});
