import { describe, expect, it } from "vitest";
import { parseConfig } from "./config.js";

describe("parseConfig", () => {
  it("defaults ADB_PATH to adb", () => {
    expect(parseConfig({})).toEqual({ adbPath: "adb" });
    expect(parseConfig({ ADB_PATH: "  " })).toEqual({ adbPath: "adb" });
  });

  it("reads ADB_PATH", () => {
    expect(parseConfig({ ADB_PATH: "C:\\platform-tools\\adb.exe" })).toEqual({ adbPath: "C:\\platform-tools\\adb.exe" });
  });
});
