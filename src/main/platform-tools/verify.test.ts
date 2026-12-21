import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { hasZipSignature, verifyAdbExecutable } from "./verify.js";

describe("hasZipSignature", () => {
  it("recognises a zip local header", () => {
    expect(hasZipSignature(Buffer.from([0x50, 0x4b, 0x03, 0x04]))).toBe(true);
    expect(hasZipSignature(Buffer.from("<html>"))).toBe(false);
    expect(hasZipSignature(Buffer.alloc(0))).toBe(false);
  });
});

describe("verifyAdbExecutable", () => {
  it("accepts a Windows executable", () => {
    const dir = mkdtempSync(join(tmpdir(), "ghosthands-verify-"));
    try {
      const file = join(dir, "adb.exe");
      writeFileSync(file, Buffer.from("MZ fake adb"));
      expect(() => verifyAdbExecutable(file)).not.toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("rejects a missing file or a non-executable", () => {
    const dir = mkdtempSync(join(tmpdir(), "ghosthands-verify-"));
    try {
      expect(() => verifyAdbExecutable(join(dir, "adb.exe"))).toThrow(/did not contain/);
      const file = join(dir, "not-adb.exe");
      writeFileSync(file, "plain text");
      expect(() => verifyAdbExecutable(file)).toThrow(/not a Windows program/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
