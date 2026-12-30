import { describe, expect, it } from "vitest";
import { parseAndroidSdkConfig, parseConfig } from "./config.js";

describe("parseAndroidSdkConfig", () => {
  it("reads configured SDK roots and local app data", () => {
    expect(
      parseAndroidSdkConfig({
        ANDROID_HOME: " /opt/android ",
        ANDROID_SDK_ROOT: "/opt/sdk",
        LOCALAPPDATA: "C:\\Users\\me\\AppData\\Local",
      }),
    ).toEqual({
      sdkRoots: ["/opt/android", "/opt/sdk"],
      localAppData: "C:\\Users\\me\\AppData\\Local",
    });
  });

  it("returns empty settings for an empty environment", () => {
    expect(parseAndroidSdkConfig({})).toEqual({ sdkRoots: [], localAppData: undefined });
  });
});

describe("parseConfig", () => {
  it("has nothing set for an empty environment", () => {
    expect(parseConfig({})).toEqual({
      adbPath: undefined,
      sdkRoots: [],
      appData: undefined,
      localAppData: undefined,
      rendererDevUrl: undefined,
      mcpPort: 47110,
      desktop: false,
      browser: { enabled: false, path: undefined, programFolders: [] },
    });
    expect(parseConfig({ ADB_PATH: "  " }).adbPath).toBeUndefined();
  });

  it("reads adb, SDK folders and the renderer dev server", () => {
    expect(
      parseConfig({
        ADB_PATH: "C:\\platform-tools\\adb.exe",
        ANDROID_HOME: "/opt/android",
        ANDROID_SDK_ROOT: "/opt/sdk",
        APPDATA: "C:\\Users\\me\\AppData\\Roaming",
        LOCALAPPDATA: "C:\\Users\\me\\AppData\\Local",
        ELECTRON_RENDERER_URL: "http://localhost:5173",
      }),
    ).toEqual({
      adbPath: "C:\\platform-tools\\adb.exe",
      sdkRoots: ["/opt/android", "/opt/sdk"],
      appData: "C:\\Users\\me\\AppData\\Roaming",
      localAppData: "C:\\Users\\me\\AppData\\Local",
      rendererDevUrl: "http://localhost:5173",
      mcpPort: 47110,
      desktop: false,
      browser: { enabled: false, path: undefined, programFolders: ["C:\\Users\\me\\AppData\\Local"] },
    });
  });

  it("reads the MCP port and rejects bad ones", () => {
    expect(parseConfig({ GHOSTHANDS_MCP_PORT: "50000" }).mcpPort).toBe(50000);
    expect(() => parseConfig({ GHOSTHANDS_MCP_PORT: "80" })).toThrow(/Invalid configuration/);
    expect(() => parseConfig({ GHOSTHANDS_MCP_PORT: "abc" })).toThrow(/port number/);
  });

  it("turns browsers on only with GHOSTHANDS_BROWSER=1", () => {
    expect(parseConfig({ GHOSTHANDS_BROWSER: "1", ProgramFiles: "C:\\Program Files" }).browser).toEqual({
      enabled: true,
      path: undefined,
      programFolders: ["C:\\Program Files"],
    });
    expect(parseConfig({ GHOSTHANDS_BROWSER: "true" }).browser.enabled).toBe(false);
  });
});
