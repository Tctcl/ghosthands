import { describe, expect, it } from "vitest";
import { CAMERA_GUIDE_URL, resolveAudioSource } from "./camera.js";

describe("resolveAudioSource", () => {
  it("uses the microphone when it is on, even if the phone speaker is also on", () => {
    expect(resolveAudioSource({ mic: true, phoneSpeaker: false })).toBe("mic");
    expect(resolveAudioSource({ mic: true, phoneSpeaker: true })).toBe("mic");
  });

  it("uses the phone speaker output when only that is on", () => {
    expect(resolveAudioSource({ mic: false, phoneSpeaker: true })).toBe("output");
  });

  it("starts no audio stream when both are off", () => {
    expect(resolveAudioSource({ mic: false, phoneSpeaker: false })).toBeUndefined();
  });

  it("links to the camera and audio guide", () => {
    expect(CAMERA_GUIDE_URL).toBe("https://tctcl.de/apps/ghosthands/docs/camera-and-audio/");
  });
});
