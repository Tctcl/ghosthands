import { describe, expect, it } from "vitest";
import { parseConfig } from "./config.js";

describe("parseConfig", () => {
  it("has nothing set for an empty environment", () => {
    expect(parseConfig({})).toEqual({ adbPath: undefined, sdkRoots: [], localAppData: undefined, rendererDevUrl: undefined });
    expect(parseConfig({ ADB_PATH: "  " }).adbPath).toBeUndefined();
  });

  it("reads adb, SDK folders and the renderer dev server", () => {
    expect(
      parseConfig({
        ADB_PATH: "C:\\platform-tools\\adb.exe",
        ANDROID_HOME: "/opt/android",
        ANDROID_SDK_ROOT: "/opt/sdk",
        LOCALAPPDATA: "C:\\Users\\me\\AppData\\Local",
        ELECTRON_RENDERER_URL: "http://localhost:5173",
      }),
    ).toEqual({
      adbPath: "C:\\platform-tools\\adb.exe",
      sdkRoots: ["/opt/android", "/opt/sdk"],
      localAppData: "C:\\Users\\me\\AppData\\Local",
      rendererDevUrl: "http://localhost:5173",
    });
  });
});
