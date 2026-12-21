import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { extractPlatformTools, platformToolsEntryPath, readZip, ZipError } from "./unzip.js";
import { buildZip } from "./zip-fixture.js";

describe("readZip", () => {
  it("reads stored and deflated entries", () => {
    const zip = buildZip([
      { name: "platform-tools/", data: "" },
      { name: "platform-tools/hello.txt", data: "stored data", method: "stored" },
      { name: "platform-tools/adb.exe", data: "MZdeflated binary", method: "deflate" },
    ]);
    const entries = readZip(zip);
    expect(entries.map((entry) => entry.name)).toEqual([
      "platform-tools/",
      "platform-tools/hello.txt",
      "platform-tools/adb.exe",
    ]);
    expect(entries[0]?.directory).toBe(true);
    expect(entries[1]?.data.toString("utf8")).toBe("stored data");
    expect(entries[2]?.data.toString("utf8")).toBe("MZdeflated binary");
  });

  it("rejects a bad checksum", () => {
    const zip = buildZip([{ name: "platform-tools/adb.exe", data: "MZ", crc: 12345 }]);
    expect(() => readZip(zip)).toThrow(ZipError);
    expect(() => readZip(zip)).toThrow(/checksum/);
  });

  it("rejects an unsupported compression method", () => {
    const zip = buildZip([{ name: "platform-tools/adb.exe", data: "MZ", method: "unsupported" }]);
    expect(() => readZip(zip)).toThrow(/unsupported compression method/);
  });

  it("rejects encrypted entries", () => {
    const zip = buildZip([{ name: "platform-tools/adb.exe", data: "MZ", flags: 0x0801 }]);
    expect(() => readZip(zip)).toThrow(/Encrypted/);
  });

  it("rejects a symlink entry", () => {
    const zip = buildZip([
      { name: "platform-tools/link", data: "target", externalAttributes: (0o120777 << 16) >>> 0 },
    ]);
    expect(() => readZip(zip)).toThrow(/symbolic link/);
  });

  it("rejects files that are not zips", () => {
    expect(() => readZip(Buffer.from("<html>not a zip</html>"))).toThrow(/not a zip/);
    expect(() => readZip(Buffer.alloc(0))).toThrow(/not a zip/);
  });

  it("rejects truncated zips", () => {
    const zip = buildZip([{ name: "platform-tools/adb.exe", data: "MZ" }]);
    expect(() => readZip(zip.subarray(0, zip.length - 8))).toThrow(/zip/i);
  });

  it("enforces the size limits", () => {
    const zip = buildZip([{ name: "platform-tools/adb.exe", data: "MZ".repeat(200), method: "deflate" }]);
    expect(() => readZip(zip, { maxEntryBytes: 100 })).toThrow(/too large/);
    expect(() => readZip(zip, { maxTotalBytes: 100 })).toThrow(/too large/);
  });
});

describe("platformToolsEntryPath", () => {
  it("accepts entries under platform-tools/", () => {
    expect(platformToolsEntryPath("platform-tools/adb.exe", false)).toBe("platform-tools/adb.exe");
    expect(platformToolsEntryPath("platform-tools/", true)).toBe("platform-tools");
  });

  it("rejects traversal, absolute paths, drive letters and other folders", () => {
    expect(() => platformToolsEntryPath("platform-tools/../../evil", false)).toThrow(/escape/);
    expect(() => platformToolsEntryPath("platform-tools\\..\\..\\evil", false)).toThrow(/escape/);
    expect(() => platformToolsEntryPath("/etc/passwd", false)).toThrow(/absolute/);
    expect(() => platformToolsEntryPath("C:\\Windows\\evil.exe", false)).toThrow(/absolute/);
    expect(() => platformToolsEntryPath("C:/Windows/evil.exe", false)).toThrow(/absolute/);
    expect(() => platformToolsEntryPath("other/file.txt", false)).toThrow(/outside platform-tools/);
    expect(() => platformToolsEntryPath("platform-tools/adb.exe\0", false)).toThrow(/invalid path/);
  });
});

describe("extractPlatformTools", () => {
  it("writes platform-tools files into the destination folder", () => {
    const root = mkdtempSync(join(tmpdir(), "ghosthands-unzip-"));
    try {
      const zip = buildZip([
        { name: "platform-tools/", data: "" },
        { name: "platform-tools/adb.exe", data: "MZadb", method: "deflate" },
        { name: "platform-tools/lib/AdbWinApi.dll", data: "dll", method: "stored" },
      ]);
      const extracted = extractPlatformTools(zip, root);
      expect(extracted).toEqual(["platform-tools/adb.exe", "platform-tools/lib/AdbWinApi.dll"]);
      expect(readFileSync(join(root, "platform-tools", "adb.exe"), "utf8")).toBe("MZadb");
      expect(readFileSync(join(root, "platform-tools", "lib", "AdbWinApi.dll"), "utf8")).toBe("dll");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("does not write anything when an entry escapes", () => {
    const root = mkdtempSync(join(tmpdir(), "ghosthands-unzip-"));
    try {
      const zip = buildZip([
        { name: "platform-tools/adb.exe", data: "MZadb" },
        { name: "platform-tools/../../evil.txt", data: "evil" },
      ]);
      expect(() => extractPlatformTools(zip, root)).toThrow(/escape/);
      expect(existsSync(join(root, "platform-tools"))).toBe(false);
      expect(existsSync(join(root, "..", "evil.txt"))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
