import { describe, expect, it } from "vitest";
import { CAMERA_GUIDE_URL } from "../../shared/camera.js";
import {
  UnavailableAudioBackend,
  UnavailableCameraBackend,
  selectAudioBackend,
  selectCameraBackend,
} from "./backend.js";

describe("platform selection", () => {
  it("picks DirectShow on Windows and v4l2loopback on Linux", () => {
    expect(selectCameraBackend("win32")).toBe("directshow");
    expect(selectCameraBackend("linux")).toBe("v4l2loopback");
    expect(selectCameraBackend("darwin")).toBe("unsupported");
  });

  it("picks VB-Cable on Windows and PipeWire on Linux for audio", () => {
    expect(selectAudioBackend("win32")).toBe("vb-cable");
    expect(selectAudioBackend("linux")).toBe("pipewire");
    expect(selectAudioBackend("darwin")).toBe("unsupported");
  });
});

describe("unavailable backends", () => {
  it("explains that the Windows virtual camera helper is unavailable", async () => {
    const directshow = await new UnavailableCameraBackend("directshow").available();
    expect(directshow.available).toBe(false);
    expect(directshow.reason).toMatch(/helper is not available/);
    expect(directshow.guideUrl).toBe(CAMERA_GUIDE_URL);
  });

  it("refuses to start a backend that is not available", async () => {
    const camera = new UnavailableCameraBackend("directshow");
    await expect(camera.start({ width: 1280, height: 720, fps: 30, pixelFormat: "nv12" })).rejects.toThrow(/helper is not available/);
    const audio = new UnavailableAudioBackend("vb-cable");
    await expect(audio.start({ sampleRate: 48_000, channels: 2, encoding: "s16le" })).rejects.toThrow(/VB-Cable/);
  });
});
