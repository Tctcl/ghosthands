import { describe, expect, it } from "vitest";
import {
  DEFAULT_APP_SETTINGS,
  appSettingsSchema,
  parseStoredAppSettings,
  videoOptionsFromSettings,
} from "./settings.js";

describe("app settings", () => {
  it("starts with the scrcpy defaults and the default virtual device names", () => {
    expect(DEFAULT_APP_SETTINGS).toEqual({
      video: { maxSize: 1920, maxFps: 60, bitRate: 8_000_000, codec: "h264" },
      audio: {
        forwarding: false,
        sampleRate: 48_000,
        bufferMs: 80,
        cameraName: "Ghosthands Camera",
        micName: "Ghosthands Microphone",
      },
      evidence: { keep: true },
      shortcuts: { changed: {}, custom: [] },
      chatAgent: null,
    });
  });

  it("keeps pictures on by default and reads the setting tolerantly", () => {
    expect(DEFAULT_APP_SETTINGS.evidence.keep).toBe(true);
    expect(
      appSettingsSchema.safeParse({
        ...DEFAULT_APP_SETTINGS,
        evidence: { keep: "yes" },
      }).success,
    ).toBe(false);
    expect(parseStoredAppSettings({
      ...DEFAULT_APP_SETTINGS,
      evidence: { keep: false },
    }).evidence.keep).toBe(false);
    const old = parseStoredAppSettings({
      video: DEFAULT_APP_SETTINGS.video,
      audio: DEFAULT_APP_SETTINGS.audio,
    });
    expect(old.evidence.keep).toBe(true);
    expect(parseStoredAppSettings({ evidence: { keep: "no" } }).evidence.keep).toBe(true);
  });

  it("validates names and audio choices", () => {
    expect(appSettingsSchema.safeParse(DEFAULT_APP_SETTINGS).success).toBe(true);
    expect(
      appSettingsSchema.safeParse({
        ...DEFAULT_APP_SETTINGS,
        audio: { ...DEFAULT_APP_SETTINGS.audio, cameraName: "" },
      }).success,
    ).toBe(false);
    expect(
      appSettingsSchema.safeParse({
        ...DEFAULT_APP_SETTINGS,
        audio: { ...DEFAULT_APP_SETTINGS.audio, sampleRate: 22_050 },
      }).success,
    ).toBe(false);
    expect(
      appSettingsSchema.safeParse({
        ...DEFAULT_APP_SETTINGS,
        video: { ...DEFAULT_APP_SETTINGS.video, codec: "h265" },
      }).success,
    ).toBe(false);
  });

  it("keeps valid fields and replaces malformed ones when reading a saved file", () => {
    const parsed = parseStoredAppSettings({
      video: { maxSize: 1080, maxFps: "fast", bitRate: 4_000_000, codec: "h264" },
      audio: { forwarding: true, sampleRate: 44_100, bufferMs: 999, cameraName: "My Camera", micName: "bad;name" },
    });
    expect(parsed.video).toEqual({
      maxSize: 1080,
      maxFps: DEFAULT_APP_SETTINGS.video.maxFps,
      bitRate: 4_000_000,
      codec: "h264",
    });
    expect(parsed.audio).toEqual({
      forwarding: true,
      sampleRate: 44_100,
      bufferMs: DEFAULT_APP_SETTINGS.audio.bufferMs,
      cameraName: "My Camera",
      micName: DEFAULT_APP_SETTINGS.audio.micName,
    });
    expect(parseStoredAppSettings("not an object")).toEqual(DEFAULT_APP_SETTINGS);
  });

  it("converts video defaults to scrcpy options", () => {
    expect(videoOptionsFromSettings(DEFAULT_APP_SETTINGS.video)).toEqual({
      maxSize: 1920,
      maxFps: 60,
      bitRate: 8_000_000,
      codec: "h264",
    });
  });
});
