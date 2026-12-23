import { posix, win32 } from "node:path";
import { describe, expect, it } from "vitest";
import { resolveAdbPath } from "./adb-path.js";

const none = { adbPath: undefined, sdkRoots: [], localAppData: undefined };
const always = () => true;

describe("resolveAdbPath", () => {
  it("uses ADB_PATH when set, without looking further", () => {
    expect(resolveAdbPath({ ...none, adbPath: "/custom/adb" }, { platform: "linux", homeDir: "/home/me", exists: always })).toBe(
      "/custom/adb",
    );
  });

  it("prefers ANDROID_HOME over the default SDK folder", () => {
    const want = posix.join("/opt/android", "platform-tools", "adb");
    const lookup = { platform: "linux" as const, homeDir: "/home/me", exists: () => true };
    expect(resolveAdbPath({ ...none, sdkRoots: ["/opt/android"] }, lookup)).toBe(want);
  });

  it("finds Android Studio's SDK on Windows", () => {
    const local = "C:\\Users\\me\\AppData\\Local";
    const want = win32.join(local, "Android", "Sdk", "platform-tools", "adb.exe");
    const lookup = { platform: "win32" as const, homeDir: "C:\\Users\\me", exists: (p: string) => p === want };
    expect(resolveAdbPath({ ...none, localAppData: local }, lookup)).toBe(want);
  });

  it("finds the default SDK on macOS and Linux", () => {
    const mac = posix.join("/Users/me", "Library", "Android", "sdk", "platform-tools", "adb");
    expect(resolveAdbPath(none, { platform: "darwin", homeDir: "/Users/me", exists: (p) => p === mac })).toBe(mac);
    const linux = posix.join("/home/me", "Android", "Sdk", "platform-tools", "adb");
    expect(resolveAdbPath(none, { platform: "linux", homeDir: "/home/me", exists: (p) => p === linux })).toBe(linux);
  });

  it("finds the downloaded platform-tools copy after SDK folders and before PATH", () => {
    const local = "C:\\Users\\me\\AppData\\Local";
    const userData = "C:\\Users\\me\\AppData\\Roaming\\Ghosthands";
    const downloaded = win32.join(userData, "platform-tools", "adb.exe");
    const lookup = {
      platform: "win32" as const,
      homeDir: "C:\\Users\\me",
      userDataDir: userData,
      exists: (p: string) => p === downloaded,
    };
    expect(resolveAdbPath({ ...none, localAppData: local }, lookup)).toBe(downloaded);
  });

  it("prefers an SDK adb over the downloaded copy", () => {
    const userData = "C:\\Users\\me\\AppData\\Roaming\\Ghosthands";
    const downloaded = win32.join(userData, "platform-tools", "adb.exe");
    const sdk = win32.join("C:\\Android", "platform-tools", "adb.exe");
    const lookup = {
      platform: "win32" as const,
      homeDir: "C:\\Users\\me",
      userDataDir: userData,
      exists: (p: string) => p === downloaded || p === sdk,
    };
    expect(resolveAdbPath({ ...none, sdkRoots: ["C:\\Android"] }, lookup)).toBe(sdk);
  });

  it("prefers ADB_PATH over the downloaded copy", () => {
    const userData = "/home/me/.config/Ghosthands";
    const lookup = {
      platform: "linux" as const,
      homeDir: "/home/me",
      userDataDir: userData,
      exists: () => true,
    };
    expect(resolveAdbPath({ ...none, adbPath: "/custom/adb" }, lookup)).toBe("/custom/adb");
  });

  it("falls back to adb on PATH", () => {
    expect(resolveAdbPath(none, { platform: "linux", homeDir: "/home/me", exists: () => false })).toBe("adb");
  });
});
