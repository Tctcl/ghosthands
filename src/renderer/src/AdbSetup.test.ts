import { describe, expect, it } from "vitest";
import { adbSetupMissing, platformLabel } from "./AdbSetup";

describe("adb setup text", () => {
  it("names the computer's platform for people instead of Node codes", () => {
    expect(platformLabel("win32")).toBe("Windows");
    expect(platformLabel("darwin")).toBe("macOS");
    expect(platformLabel("linux")).toBe("Linux");
    expect(platformLabel(undefined)).toBe("Unknown");
    expect(platformLabel("freebsd")).toBe("Unknown");
  });

  it("offers the download only when adb is missing or has an error", () => {
    expect(adbSetupMissing({ adbPath: "C:\\platform-tools\\adb.exe" }, undefined)).toBe(false);
    expect(adbSetupMissing({ adbPath: "" }, undefined)).toBe(true);
    expect(adbSetupMissing({ adbPath: "C:\\adb.exe", error: "adb was not found." }, undefined)).toBe(true);
    expect(adbSetupMissing(undefined, "adb was not found.")).toBe(true);
    expect(adbSetupMissing(undefined, undefined)).toBe(false);
  });
});
