import { describe, expect, it } from "vitest";
import { CAMERA_GUIDE_URL } from "../../shared/camera.js";
import {
  UnavailableAudioBackend,
  UnavailableCameraBackend,
  parseWindowsBuild,
  selectAudioBackend,
  selectCameraBackend,
} from "./backend.js";

describe("Windows build parsing", () => {
  it("reads the build number from os.release()", () => {
    expect(parseWindowsBuild("10.0.22631")).toBe(22_631);
    expect(parseWindowsBuild("10.0.19045.4291")).toBe(19_045);
    expect(parseWindowsBuild("10.0.22000")).toBe(22_000);
  });

  it("returns undefined for malformed releases", () => {
    expect(parseWindowsBuild("")).toBeUndefined();
    expect(parseWindowsBuild("Linux 6.8")).toBeUndefined();
    expect(parseWindowsBuild("10.0")).toBeUndefined();
  });
});

describe("platform selection", () => {
  it("picks Media Foundation on Windows 11, DirectShow on Windows 10 and v4l2loopback on Linux", () => {
    expect(selectCameraBackend("win32", "10.0.22631")).toBe("mf");
    expect(selectCameraBackend("win32", "10.0.22000")).toBe("mf");
    expect(selectCameraBackend("win32", "10.0.21999")).toBe("directshow");
    expect(selectCameraBackend("win32", "10.0.19045")).toBe("directshow");
    expect(selectCameraBackend("win32", "unknown")).toBe("directshow");
    expect(selectCameraBackend("linux", "6.8.0")).toBe("v4l2loopback");
    expect(selectCameraBackend("darwin", "24.0.0")).toBe("unsupported");
  });

  it("picks VB-Cable on Windows and PipeWire on Linux for audio", () => {
    expect(selectAudioBackend("win32")).toBe("vb-cable");
    expect(selectAudioBackend("linux")).toBe("pipewire");
    expect(selectAudioBackend("darwin")).toBe("unsupported");
  });
});

describe("unavailable backends", () => {
  it("explains that the Windows virtual camera helper is not in Ghosthands yet", async () => {
    const mf = await new UnavailableCameraBackend("mf").available();
    expect(mf.available).toBe(false);
    expect(mf.backend).toBe("mf");
    expect(mf.reason).toMatch(/not in Ghosthands yet/);
    expect(mf.reason).toMatch(/MFCreateVirtualCamera/);
    expect(mf.guideUrl).toBe(CAMERA_GUIDE_URL);

    const directshow = await new UnavailableCameraBackend("directshow").available();
    expect(directshow.available).toBe(false);
    expect(directshow.reason).toMatch(/DirectShow/);
    expect(directshow.reason).toMatch(/Windows Camera/);
    expect(directshow.guideUrl).toBe(CAMERA_GUIDE_URL);
  });

  it("refuses to start a backend that is not available", async () => {
    const camera = new UnavailableCameraBackend("mf");
    await expect(camera.start({ width: 1280, height: 720, fps: 30, pixelFormat: "nv12" })).rejects.toThrow(/not in Ghosthands/);
    const audio = new UnavailableAudioBackend("vb-cable");
    await expect(audio.start({ sampleRate: 48_000, channels: 2, encoding: "s16le" })).rejects.toThrow(/VB-Cable/);
  });
});
