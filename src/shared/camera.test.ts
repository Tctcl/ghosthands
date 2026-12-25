import { describe, expect, it } from "vitest";
import {
  AUDIO_BUFFER_OPTIONS,
  AUDIO_CHANNEL_OPTIONS,
  AUDIO_SAMPLE_RATE_OPTIONS,
  CAMERA_GUIDE_URL,
  DEFAULT_CAMERA_SETTINGS,
  buildDriverSetupGuide,
  cameraNameFor,
  micNameFor,
  resolveAudioSource,
  sanitizeDeviceName,
} from "./camera.js";

describe("resolveAudioSource", () => {
  it("uses the microphone when it is on, even if the phone speaker is also on", () => {
    expect(resolveAudioSource({ mic: true, phoneSpeaker: false })).toBe("mic");
    expect(resolveAudioSource({ mic: true, phoneSpeaker: true })).toBe("mic");
  });

  it("uses the phone speaker output when only that is on", () => {
    expect(resolveAudioSource({ mic: false, phoneSpeaker: true })).toBe("output");
    expect(resolveAudioSource({ mic: false, phoneSpeaker: true, copySound: true })).toBe("playback");
  });

  it("starts no audio stream when both are off", () => {
    expect(resolveAudioSource({ mic: false, phoneSpeaker: false })).toBeUndefined();
  });

  it("links to the camera and audio guide", () => {
    expect(CAMERA_GUIDE_URL).toBe("https://tctcl.de/apps/ghosthands/docs/camera-and-audio/");
  });
});

describe("audio format options", () => {
  it("defaults to 48 kHz stereo with an 80 ms buffer", () => {
    expect(DEFAULT_CAMERA_SETTINGS.audioOnly).toBe(false);
    expect(DEFAULT_CAMERA_SETTINGS.audioSampleRate).toBe(48_000);
    expect(DEFAULT_CAMERA_SETTINGS.audioChannels).toBe(2);
    expect(DEFAULT_CAMERA_SETTINGS.audioBufferMs).toBe(80);
  });

  it("explains each option in plain words", () => {
    expect(AUDIO_SAMPLE_RATE_OPTIONS.map((option) => option.value)).toEqual([48_000, 44_100, 32_000, 16_000]);
    for (const option of [...AUDIO_SAMPLE_RATE_OPTIONS, ...AUDIO_CHANNEL_OPTIONS, ...AUDIO_BUFFER_OPTIONS]) {
      expect(option.label).not.toBe("");
      expect(option.note.length).toBeGreaterThan(10);
    }
    expect(AUDIO_CHANNEL_OPTIONS.map((option) => option.label)).toEqual(["Mono", "Stereo"]);
    expect(AUDIO_BUFFER_OPTIONS[0]?.value).toBeLessThan(AUDIO_BUFFER_OPTIONS[2]?.value ?? 0);
  });
});

describe("virtual device names", () => {
  it("names the camera and microphone after the phone", () => {
    expect(cameraNameFor("Pixel 7 Pro")).toBe("Ghosthands Camera (Pixel 7 Pro)");
    expect(micNameFor("Pixel 7 Pro")).toBe("Ghosthands Microphone (Pixel 7 Pro)");
    expect(cameraNameFor(undefined)).toBe("Ghosthands Camera");
    expect(micNameFor(undefined)).toBe("Ghosthands Microphone");
    expect(cameraNameFor("Pixel 7 Pro", "My Camera")).toBe("My Camera (Pixel 7 Pro)");
  });

  it("keeps device names safe in copyable commands", () => {
    expect(sanitizeDeviceName("Pixel 7 Pro")).toBe("Pixel 7 Pro");
    expect(sanitizeDeviceName('Pixel "7"; rm -rf /')).toBe("Pixel 7 rm -rf");
    expect(sanitizeDeviceName("  SM-S918B  ")).toBe("SM-S918B");
    expect(sanitizeDeviceName("   ")).toBeUndefined();
    expect(sanitizeDeviceName(undefined)).toBeUndefined();
  });
});

describe("driver setup guide", () => {
  it("shows the VB-Cable and helper steps on Windows", () => {
    const guide = buildDriverSetupGuide("win32", "Pixel 7 Pro");
    expect(guide.platform).toBe("windows");
    expect(guide.steps.map((step) => step.title)).toEqual(["Install VB-Cable", "Add the virtual camera"]);
    expect(guide.steps[0]?.link?.url).toBe("https://vb-audio.com/Cable/");
    expect(guide.steps[1]?.commands?.[0]?.command).toContain('Camera (Pixel 7 Pro)');
  });

  it("shows copyable commands for apt, dnf and pacman with the phone's card_label on Linux", () => {
    const guide = buildDriverSetupGuide("linux", "Pixel 7 Pro");
    expect(guide.platform).toBe("linux");
    const install = guide.steps[0]?.commands ?? [];
    expect(install.map((entry) => entry.label)).toEqual([
      "Debian / Ubuntu (apt)",
      "Fedora: enable RPM Fusion",
      "Fedora (dnf)",
      "Arch Linux (pacman)",
    ]);
    expect(install.find((entry) => entry.label.includes("apt"))?.command).toContain("sudo apt install");
    expect(install.find((entry) => entry.label.includes("dnf"))?.command).toContain("akmod-v4l2loopback");
    expect(install.find((entry) => entry.label.includes("pacman"))?.command).toContain("v4l2loopback-dkms");
    const load = guide.steps[1]?.commands?.[0]?.command ?? "";
    expect(load).toContain('card_label="Ghosthands Camera (Pixel 7 Pro)"');
    expect(load).toContain("exclusive_caps=1");
  });

  it("has no steps on other systems and never runs commands itself", () => {
    expect(buildDriverSetupGuide("darwin", undefined).steps).toEqual([]);
    expect(buildDriverSetupGuide(undefined, undefined).platform).toBe("other");
  });
});
