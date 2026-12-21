import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { PlatformToolsFetch } from "./download.js";
import { installPlatformTools } from "./install.js";
import { buildZip } from "./zip-fixture.js";

function fakeFetchFor(body: Buffer): PlatformToolsFetch {
  return async () => new Response(new Uint8Array(body), { status: 200 });
}

describe("installPlatformTools", () => {
  it("unpacks platform-tools into the app data folder and returns adb.exe", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ghosthands-install-"));
    try {
      const zip = buildZip([
        { name: "platform-tools/", data: "" },
        { name: "platform-tools/adb.exe", data: "MZ fake adb", method: "deflate" },
        { name: "platform-tools/AdbWinApi.dll", data: "dll", method: "stored" },
      ]);
      const adb = await installPlatformTools({ userDataDir: dir, fetch: fakeFetchFor(zip) });
      expect(adb).toBe(join(dir, "platform-tools", "adb.exe"));
      expect(readFileSync(adb, "utf8")).toBe("MZ fake adb");
      expect(readFileSync(join(dir, "platform-tools", "AdbWinApi.dll"), "utf8")).toBe("dll");
      expect(readdirSync(dir).filter((name) => name.startsWith(".platform-tools-install-"))).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("replaces an older downloaded copy", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ghosthands-install-"));
    try {
      mkdirSync(join(dir, "platform-tools"), { recursive: true });
      writeFileSync(join(dir, "platform-tools", "adb.exe"), "MZ old", "utf8");
      const zip = buildZip([{ name: "platform-tools/adb.exe", data: "MZ new", method: "deflate" }]);
      await installPlatformTools({ userDataDir: dir, fetch: fakeFetchFor(zip) });
      expect(readFileSync(join(dir, "platform-tools", "adb.exe"), "utf8")).toBe("MZ new");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("rejects a response that is not a zip and leaves no platform-tools folder", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ghosthands-install-"));
    try {
      await expect(
        installPlatformTools({ userDataDir: dir, fetch: fakeFetchFor(Buffer.from("<html>error</html>")) }),
      ).rejects.toThrow(/not return a zip/);
      expect(existsSync(join(dir, "platform-tools"))).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("rejects a zip without adb.exe and keeps an older copy", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ghosthands-install-"));
    try {
      mkdirSync(join(dir, "platform-tools"), { recursive: true });
      writeFileSync(join(dir, "platform-tools", "adb.exe"), "MZ old", "utf8");
      const zip = buildZip([{ name: "platform-tools/readme.txt", data: "no adb", method: "stored" }]);
      await expect(installPlatformTools({ userDataDir: dir, fetch: fakeFetchFor(zip) })).rejects.toThrow(
        /did not contain/,
      );
      expect(readFileSync(join(dir, "platform-tools", "adb.exe"), "utf8")).toBe("MZ old");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("rejects an archive with a path traversal entry", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ghosthands-install-"));
    try {
      const zip = buildZip([
        { name: "platform-tools/adb.exe", data: "MZ fake adb", method: "stored" },
        { name: "platform-tools/../../evil.txt", data: "evil", method: "stored" },
      ]);
      await expect(installPlatformTools({ userDataDir: dir, fetch: fakeFetchFor(zip) })).rejects.toThrow(/escape/);
      expect(existsSync(join(dir, "platform-tools"))).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
