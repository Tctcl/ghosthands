import { describe, expect, it } from "vitest";
import { CAMERA_GUIDE_URL } from "../../shared/camera.js";
import { WindowsVbCableAudioBackend } from "./windows.js";

const format = { sampleRate: 48_000, channels: 2, encoding: "s16le" as const };

describe("WindowsVbCableAudioBackend", () => {
  it("is available when CABLE Input is present", async () => {
    const backend = new WindowsVbCableAudioBackend({
      queryDevices: async () => "CABLE Input (VB-Audio Virtual Cable)\nCABLE Output (VB-Audio Virtual Cable)\n",
    });
    expect(await backend.available()).toEqual({ available: true, backend: "vb-cable" });
    await backend.start(format);
    expect(() => backend.pushFrame({ data: new Uint8Array([1, 2]) })).not.toThrow();
    backend.stop();
    expect(() => backend.pushFrame({ data: new Uint8Array([1, 2]) })).toThrow(/Start/);
  });

  it("reports VB-Cable missing with the guide link", async () => {
    const backend = new WindowsVbCableAudioBackend({
      queryDevices: async () => "Speakers (Realtek High Definition Audio)\n",
    });
    const availability = await backend.available();
    expect(availability.available).toBe(false);
    expect(availability.reason).toMatch(/CABLE Input/);
    expect(availability.guideUrl).toBe(CAMERA_GUIDE_URL);
    await expect(backend.start(format)).rejects.toThrow(/CABLE Input/);
  });

  it("reports when the sound device query fails", async () => {
    const backend = new WindowsVbCableAudioBackend({
      queryDevices: async () => {
        throw new Error("powershell missing");
      },
    });
    const availability = await backend.available();
    expect(availability.available).toBe(false);
    expect(availability.reason).toMatch(/Could not read/);
  });
});
