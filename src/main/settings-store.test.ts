import { describe, expect, it } from "vitest";
import { DEFAULT_ONBOARDING_PROGRESS } from "../shared/onboarding.js";
import { DEFAULT_APP_SETTINGS } from "../shared/settings.js";
import { parseSettings, SettingsStore, serializeSettings, type SettingsFile } from "./settings-store.js";

function memoryFile(initial?: string): SettingsFile & { readonly writes: string[] } {
  const writes: string[] = [];
  let content = initial;
  return {
    writes,
    read: () => content,
    write: (text) => {
      content = text;
      writes.push(text);
    },
  };
}

describe("SettingsStore app settings", () => {
  it("returns defaults when the file is missing, empty or broken", () => {
    expect(new SettingsStore(memoryFile()).get()).toEqual(DEFAULT_APP_SETTINGS);
    expect(new SettingsStore(memoryFile("")).get()).toEqual(DEFAULT_APP_SETTINGS);
    expect(new SettingsStore(memoryFile("{ broken")).get()).toEqual(DEFAULT_APP_SETTINGS);
  });

  it("writes validated settings and reads them back", () => {
    const file = memoryFile();
    const store = new SettingsStore(file);
    const saved = store.set({
      video: { maxSize: 1080, maxFps: 30, bitRate: 4_000_000, codec: "h264" },
      audio: { forwarding: true, sampleRate: 44_100, bufferMs: 160, cameraName: "My Phone", micName: "My Mic" },
      evidence: { keep: false },
      flowRuns: { record: true, keepDays: 30 },
      shortcuts: { changed: { macros: null }, custom: [] },
      chatAgent: "opencode",
      earlyBrowser: true,
      earlyDesktop: false,
      keepInTray: true,
    });
    expect(saved.keepInTray).toBe(true);
    expect(saved.video.maxSize).toBe(1080);
    expect(saved.evidence.keep).toBe(false);
    expect(saved.earlyBrowser).toBe(true);
    expect(saved.earlyDesktop).toBe(false);
    expect(file.writes[0]).toContain('"cameraName": "My Phone"');
    expect(file.writes[0]).toContain('"keep": false');
    expect(file.writes[0]).toContain('"earlyBrowser": true');
    expect(new SettingsStore(file).get()).toEqual(saved);
  });

  it("refuses invalid settings without writing", () => {
    const file = memoryFile();
    const store = new SettingsStore(file);
    expect(() =>
      store.set({ ...DEFAULT_APP_SETTINGS, audio: { ...DEFAULT_APP_SETTINGS.audio, cameraName: "" } }),
    ).toThrow(/Enter a device name/);
    expect(file.writes).toHaveLength(0);
  });

  it("keeps onboarding progress when app settings are saved", () => {
    const file = memoryFile();
    const store = new SettingsStore(file);
    store.setOnboarding({ ...DEFAULT_ONBOARDING_PROGRESS, setupCompleted: true });
    store.set({ ...DEFAULT_APP_SETTINGS, video: { ...DEFAULT_APP_SETTINGS.video, maxFps: 30 } });
    const reloaded = new SettingsStore(file);
    expect(reloaded.onboarding().setupCompleted).toBe(true);
    expect(reloaded.get().video.maxFps).toBe(30);
  });
});

describe("SettingsStore onboarding", () => {
  it("starts from defaults when no settings file exists", () => {
    expect(new SettingsStore(memoryFile()).onboarding()).toEqual(DEFAULT_ONBOARDING_PROGRESS);
  });

  it("saves onboarding progress as versioned JSON and reloads it", () => {
    const file = memoryFile();
    const store = new SettingsStore(file);
    const progress = {
      ...DEFAULT_ONBOARDING_PROGRESS,
      setupCompleted: true,
      setupSteps: ["welcome", "adb", "connect", "choice"],
      tourSteps: ["top-bar", "pause"],
      seenModeTours: ["games"],
    } as const;
    const saved = store.setOnboarding(progress);
    expect(saved).toEqual(progress);
    expect(file.writes).toHaveLength(1);
    expect(file.writes[0]).toBe(serializeSettings({ app: DEFAULT_APP_SETTINGS, onboarding: progress }));
    const parsed: unknown = JSON.parse(file.writes[0] ?? "{}");
    expect(parsed).toMatchObject({ schemaVersion: 1, onboarding: progress });
    expect(new SettingsStore(file).onboarding()).toEqual(progress);
  });

  it("tolerates corrupt, partial and unknown settings", () => {
    expect(new SettingsStore(memoryFile("not json")).onboarding()).toEqual(DEFAULT_ONBOARDING_PROGRESS);
    expect(new SettingsStore(memoryFile("{}")).onboarding()).toEqual(DEFAULT_ONBOARDING_PROGRESS);
    expect(
      parseSettings(JSON.stringify({ onboarding: { tourDismissed: true, tourSteps: ["pause", "nope"] } })).onboarding,
    ).toEqual({ ...DEFAULT_ONBOARDING_PROGRESS, tourDismissed: true, tourSteps: ["pause"] });
    expect(new SettingsStore(memoryFile(JSON.stringify({ onboarding: "bad" }))).onboarding()).toEqual(
      DEFAULT_ONBOARDING_PROGRESS,
    );
  });

  it("normalizes progress before writing it", () => {
    const store = new SettingsStore(memoryFile());
    const saved = store.setOnboarding({
      ...DEFAULT_ONBOARDING_PROGRESS,
      setupSteps: ["welcome", "welcome"],
      seenModeTours: ["games", "games"],
    });
    expect(saved.setupSteps).toEqual(["welcome"]);
    expect(saved.seenModeTours).toEqual(["games"]);
  });
});
