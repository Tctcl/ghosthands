import { describe, expect, it } from "vitest";
import { applyEarlySettings, parseAndroidSdkConfig, parseConfig } from "./config.js";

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
    expect(parseConfig({}, "linux")).toEqual({
      adbPath: undefined,
      sdkRoots: [],
      appData: undefined,
      localAppData: undefined,
      rendererDevUrl: undefined,
      mcpPort: 47110,
      desktop: false,
      earlyEnv: { browser: undefined, desktop: undefined },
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
      earlyEnv: { browser: undefined, desktop: undefined },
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
    expect(parseConfig({ GHOSTHANDS_BROWSER: "0" }).browser.enabled).toBe(false);
    expect(parseConfig({ GHOSTHANDS_BROWSER: "0" }).earlyEnv.browser).toBe("off");
    expect(parseConfig({ GHOSTHANDS_BROWSER: "true" }).earlyEnv.browser).toBeUndefined();
  });

  it("keeps desktop control Windows only", () => {
    expect(parseConfig({ GHOSTHANDS_DESKTOP: "1" }, "win32").desktop).toBe(true);
    expect(parseConfig({ GHOSTHANDS_DESKTOP: "1" }, "linux").desktop).toBe(false);
    expect(parseConfig({ GHOSTHANDS_DESKTOP: "0" }, "win32").desktop).toBe(false);
    expect(parseConfig({ GHOSTHANDS_DESKTOP: "0" }, "win32").earlyEnv.desktop).toBe("off");
  });
});

describe("applyEarlySettings", () => {
  it("turns browser control on when the saved switch is on", () => {
    const config = parseConfig({}, "linux");
    expect(applyEarlySettings(config, { earlyBrowser: true, earlyDesktop: false }, "linux").browser.enabled).toBe(true);
    expect(applyEarlySettings(config, { earlyBrowser: false, earlyDesktop: false }, "linux").browser.enabled).toBe(false);
  });

  it("lets GHOSTHANDS_BROWSER=1 win over an off setting, and =0 win over an on setting", () => {
    const on = parseConfig({ GHOSTHANDS_BROWSER: "1" }, "linux");
    expect(applyEarlySettings(on, { earlyBrowser: false, earlyDesktop: false }, "linux").browser.enabled).toBe(true);
    const off = parseConfig({ GHOSTHANDS_BROWSER: "0" }, "linux");
    expect(applyEarlySettings(off, { earlyBrowser: true, earlyDesktop: false }, "linux").browser.enabled).toBe(false);
  });

  it("leaves other variable values to the saved switch", () => {
    const other = parseConfig({ GHOSTHANDS_BROWSER: "true" }, "linux");
    expect(applyEarlySettings(other, { earlyBrowser: true, earlyDesktop: false }, "linux").browser.enabled).toBe(true);
    expect(applyEarlySettings(other, { earlyBrowser: false, earlyDesktop: false }, "linux").browser.enabled).toBe(false);
  });

  it("applies the desktop switch only on Windows and lets the variable decide there too", () => {
    const empty = parseConfig({}, "win32");
    expect(applyEarlySettings(empty, { earlyBrowser: false, earlyDesktop: true }, "win32").desktop).toBe(true);
    expect(applyEarlySettings(empty, { earlyBrowser: false, earlyDesktop: true }, "linux").desktop).toBe(false);
    const on = parseConfig({ GHOSTHANDS_DESKTOP: "1" }, "win32");
    expect(applyEarlySettings(on, { earlyBrowser: false, earlyDesktop: false }, "win32").desktop).toBe(true);
    const off = parseConfig({ GHOSTHANDS_DESKTOP: "0" }, "win32");
    expect(applyEarlySettings(off, { earlyBrowser: false, earlyDesktop: true }, "win32").desktop).toBe(false);
    const linuxOn = parseConfig({ GHOSTHANDS_DESKTOP: "1" }, "linux");
    expect(applyEarlySettings(linuxOn, { earlyBrowser: false, earlyDesktop: true }, "linux").desktop).toBe(false);
  });
});
