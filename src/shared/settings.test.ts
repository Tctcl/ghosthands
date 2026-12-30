import { describe, expect, it } from "vitest";
import {
  DEFAULT_APP_SETTINGS,
  FLOW_RUN_KEEP_DAYS,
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
      flowRuns: { record: false, keepDays: 7 },
      shortcuts: { changed: {}, custom: [] },
      chatAgent: null,
      earlyBrowser: false,
      earlyDesktop: false,
      keepInTray: false,
    });
    expect(FLOW_RUN_KEEP_DAYS).toEqual([1, 7, 30]);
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

  it("reads flow run settings tolerantly and keeps old files", () => {
    expect(
      appSettingsSchema.safeParse({
        ...DEFAULT_APP_SETTINGS,
        flowRuns: { record: true, keepDays: 30 },
      }).success,
    ).toBe(true);
    expect(
      appSettingsSchema.safeParse({
        ...DEFAULT_APP_SETTINGS,
        flowRuns: { record: true, keepDays: 14 },
      }).success,
    ).toBe(false);
    expect(
      parseStoredAppSettings({ ...DEFAULT_APP_SETTINGS, flowRuns: { record: true, keepDays: 1 } }).flowRuns,
    ).toEqual({ record: true, keepDays: 1 });
    for (const record of ["true", 1, "yes", null]) {
      expect(
        parseStoredAppSettings({ ...DEFAULT_APP_SETTINGS, flowRuns: { record, keepDays: 30 } }).flowRuns,
      ).toEqual({ record: false, keepDays: 30 });
    }
    for (const keepDays of [0, 2, 14, "30", null]) {
      expect(
        parseStoredAppSettings({ ...DEFAULT_APP_SETTINGS, flowRuns: { record: true, keepDays } }).flowRuns,
      ).toEqual({ record: true, keepDays: 7 });
    }
    const old = parseStoredAppSettings({
      video: { ...DEFAULT_APP_SETTINGS.video, maxFps: 30 },
      audio: { ...DEFAULT_APP_SETTINGS.audio, forwarding: true },
      evidence: { keep: false },
      shortcuts: { changed: { pause: null }, custom: [] },
      chatAgent: "opencode",
    });
    expect(old.video.maxFps).toBe(30);
    expect(old.audio.forwarding).toBe(true);
    expect(old.evidence.keep).toBe(false);
    expect(old.shortcuts).toEqual({ changed: { pause: null }, custom: [] });
    expect(old.chatAgent).toBe("opencode");
    expect(old.flowRuns).toEqual({ record: false, keepDays: 7 });
    expect(old.earlyBrowser).toBe(false);
    expect(old.earlyDesktop).toBe(false);
  });

  it("saves early browser and desktop switches after a restart and reads old files as off", () => {
    expect(
      appSettingsSchema.safeParse({ ...DEFAULT_APP_SETTINGS, earlyBrowser: true, earlyDesktop: true }).success,
    ).toBe(true);
    expect(
      appSettingsSchema.safeParse({ ...DEFAULT_APP_SETTINGS, earlyBrowser: "yes" }).success,
    ).toBe(false);
    expect(
      parseStoredAppSettings({ ...DEFAULT_APP_SETTINGS, earlyBrowser: true, earlyDesktop: true }),
    ).toMatchObject({ earlyBrowser: true, earlyDesktop: true });
    expect(parseStoredAppSettings({ video: DEFAULT_APP_SETTINGS.video })).toMatchObject({
      earlyBrowser: false,
      earlyDesktop: false,
    });
    expect(
      parseStoredAppSettings({ ...DEFAULT_APP_SETTINGS, earlyBrowser: 1, earlyDesktop: "true" }),
    ).toMatchObject({ earlyBrowser: false, earlyDesktop: false });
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
