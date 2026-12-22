import { describe, expect, it, vi } from "vitest";
import type { SpawnCommand } from "../camera/process.js";
import {
  createCaptureResolver,
  parecMonitorArgs,
  resolvePhoneAudioDexPath,
  resolveWindowsAudioHelperPath,
} from "./platform.js";

describe("audio helper paths", () => {
  it("resolves the development dex and packaged dex", () => {
    expect(
      resolvePhoneAudioDexPath({ packaged: false, resourcesPath: "/res", appPath: "/app" }),
    ).toMatch(/resources[\\/]phone-audio\.dex$/);
    expect(resolvePhoneAudioDexPath({ packaged: true, resourcesPath: "/res", appPath: "/app" })).toMatch(
      /phone-audio\.dex$/,
    );
  });

  it("resolves the Windows audio helper beside the camera helper", () => {
    expect(
      resolveWindowsAudioHelperPath({ packaged: true, resourcesPath: "C:\\res", appPath: "C:\\app" }),
    ).toBe("C:\\res\\camera-helper\\ghosthands-audio-helper.exe");
    expect(
      resolveWindowsAudioHelperPath({ packaged: false, resourcesPath: "C:\\res", appPath: "C:\\app" }),
    ).toBe("C:\\app\\native\\camera-helper\\target\\release\\ghosthands-audio-helper.exe");
  });
});

describe("parec capture arguments", () => {
  it("reads the default monitor as raw 48 kHz stereo s16le", () => {
    expect(parecMonitorArgs()).toEqual([
      "--raw",
      "--format=s16le",
      "--rate=48000",
      "--channels=2",
      "--device=@DEFAULT_MONITOR@",
    ]);
    expect(parecMonitorArgs("alsa_output.speakers.monitor")).toContain("--device=alsa_output.speakers.monitor");
  });

  it("resolves a Windows helper capture process", async () => {
    const spawn = vi.fn<SpawnCommand>(() => ({
      stdin: null,
      stdout: null,
      stderr: null,
      once: () => undefined,
      kill: () => true,
    }));
    const resolve = createCaptureResolver({
      platform: "win32",
      pathEnv: undefined,
      exists: (path) => path === "C:\\app\\ghosthands-audio-helper.exe",
      windowsHelperPath: "C:\\app\\ghosthands-audio-helper.exe",
      spawn,
    });
    const capture = await resolve();
    expect(capture.ok).toBe(true);
    if (!capture.ok) throw new Error("The capture resolver should be available.");
    capture.spawn();
    expect(spawn).toHaveBeenCalledWith("C:\\app\\ghosthands-audio-helper.exe", ["capture-loopback"]);
  });

  it("reports missing parec on Linux and missing helper on Windows", async () => {
    const linux = await createCaptureResolver({
      platform: "linux",
      pathEnv: "/usr/bin",
      exists: () => false,
      windowsHelperPath: undefined,
    })();
    expect(linux.ok).toBe(false);
    expect(linux.ok ? "" : linux.error).toMatch(/parec was not found/);

    const windows = await createCaptureResolver({
      platform: "win32",
      pathEnv: undefined,
      exists: () => false,
      windowsHelperPath: "C:\\missing.exe",
    })();
    expect(windows.ok).toBe(false);
    expect(windows.ok ? "" : windows.error).toMatch(/audio helper was not found/);
  });
});
