import { describe, expect, it } from "vitest";
import {
  BUILTIN_PRESETS,
  CAMERA_PRESETS_STORAGE_KEY,
  applyBuiltinPreset,
  applySavedPreset,
  loadPresets,
  parsePresets,
  removePreset,
  resetSettings,
  savePresets,
  upsertPreset,
} from "./presets";
import { makeLens, makeSettings } from "./fixtures";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    raw: (key: string) => data.get(key),
  };
}

describe("ready-made presets", () => {
  it("has the five looks with sensible values", () => {
    expect(BUILTIN_PRESETS.map((preset) => preset.name)).toEqual(["Product", "Portrait", "Night", "Moving", "Document"]);
    for (const preset of BUILTIN_PRESETS) {
      expect(Object.keys(preset.change).length).toBeGreaterThan(5);
    }
  });

  it("limits every preset to what the lens can do", () => {
    const lens = makeLens({
      iso: [100, 800],
      shutterNs: [125_000, 33_333_333],
      ev: { min: -1, max: 1, step: 0.1 },
      zoom: [1, 1.5],
      nearestFocus: 2,
      whiteBalance: ["auto", "daylight"],
      kelvin: false,
      stabilization: ["off"],
      processing: ["off", "fast"],
      torchLevels: 0,
    });
    const current = makeSettings();
    for (const preset of BUILTIN_PRESETS) {
      const fitted = applyBuiltinPreset(preset, current, lens);
      expect(fitted.iso === "auto" || (fitted.iso >= 100 && fitted.iso <= 800)).toBe(true);
      expect(fitted.shutterNs === "auto" || (fitted.shutterNs >= 125_000 && fitted.shutterNs <= 33_333_333)).toBe(true);
      expect(fitted.zoom).toBeLessThanOrEqual(1.5);
      expect(fitted.torch).toBe(0);
      expect(fitted.stabilization).toBe("off");
      expect(typeof fitted.whiteBalance === "number").toBe(false);
      expect(fitted.focus === "auto" || typeof fitted.focus === "object" || fitted.focus <= 2).toBe(true);
    }
  });

  it("applies the Night preset on a lens with a colour temperature", () => {
    const lens = makeLens();
    const current = makeSettings({ iso: 1600, shutterNs: 1_000_000_000, whiteBalance: "shade", focus: 5 });
    const night = BUILTIN_PRESETS.find((preset) => preset.name === "Night");
    if (night === undefined) throw new Error("Night preset missing");
    const fitted = applyBuiltinPreset(night, current, lens);
    expect(fitted.iso).toBe("auto");
    expect(fitted.whiteBalance).toBe(3800);
    expect(fitted.shutterNs).toBe(Math.round(1_000_000_000 / 15));
  });

  it("applies a saved preset to the lens in use and keeps its limits", () => {
    const saved = { name: "Studio", settings: makeSettings({ iso: 3200, zoom: 8, lens: "9", torch: 3, whiteBalance: "shade" }) };
    const lens = makeLens({ iso: [100, 800], zoom: [1, 2], torchLevels: 1, whiteBalance: ["auto", "daylight"] });
    const applied = applySavedPreset(saved, lens);
    expect(applied.lens).toBe(lens.id);
    expect(applied.iso).toBe(800);
    expect(applied.zoom).toBe(2);
    expect(applied.torch).toBe(1);
    expect(applied.whiteBalance).toBe("auto");
  });

  it("resets everything to automatic while keeping the lens", () => {
    const lens = makeLens({ id: "0:6" });
    const changed = makeSettings({
      lens: "0:6",
      iso: 800,
      shutterNs: 500_000,
      ev: 1,
      focus: 4,
      zoom: 3,
      whiteBalance: "cloudy",
      torch: 2,
      stabilization: "strong",
      lockExposure: true,
      lockWhiteBalance: true,
      noiseReduction: "off",
      sharpening: "high",
      width: 1280,
      height: 720,
      fps: 60,
      bitRate: 64_000_000,
    });
    const reset = resetSettings(lens, changed);
    expect(reset.lens).toBe("0:6");
    expect(reset.iso).toBe("auto");
    expect(reset.shutterNs).toBe("auto");
    expect(reset.ev).toBe(0);
    expect(reset.focus).toBe("auto");
    expect(reset.zoom).toBe(1);
    expect(reset.whiteBalance).toBe("auto");
    expect(reset.torch).toBe(0);
    expect(reset.stabilization).toBe("off");
    expect(reset.lockExposure).toBe(false);
    expect(reset.lockWhiteBalance).toBe(false);
    expect(reset.noiseReduction).toBe("fast");
    expect(reset.sharpening).toBe("fast");
  });
});

describe("saved presets storage", () => {
  it("saves and reloads presets", () => {
    const storage = memoryStorage();
    const presets = upsertPreset([], "  Studio  ", makeSettings({ iso: 400 }));
    savePresets(storage, presets);
    expect(loadPresets(storage)).toEqual([{ name: "Studio", settings: makeSettings({ iso: 400 }) }]);
    expect(storage.raw(CAMERA_PRESETS_STORAGE_KEY)).toContain("Studio");
  });

  it("replaces a preset of the same name and deletes one", () => {
    const first = upsertPreset([], "Studio", makeSettings({ iso: 100 }));
    const replaced = upsertPreset(first, "Studio", makeSettings({ iso: 800 }));
    expect(replaced).toHaveLength(1);
    expect(replaced[0]?.settings.iso).toBe(800);
    const two = upsertPreset(replaced, "Night walk", makeSettings({ iso: 3200 }));
    expect(two.map((preset) => preset.name)).toEqual(["Night walk", "Studio"]);
    expect(removePreset(two, "Studio").map((preset) => preset.name)).toEqual(["Night walk"]);
    expect(upsertPreset(two, "   ", makeSettings())).toBe(two);
  });

  it("ignores broken or unknown stored data", () => {
    for (const raw of [null, "{ broken", "{}", "[]", JSON.stringify([{ name: "", settings: {} }]), JSON.stringify([{ name: "x", settings: { iso: 1 } }])]) {
      expect(parsePresets(raw)).toEqual([]);
    }
    const mixed = JSON.stringify([
      { name: "Good", settings: makeSettings({ iso: 400 }) },
      { name: "Bad", settings: { lens: "0" } },
      { name: "Good", settings: makeSettings({ iso: 800 }) },
    ]);
    expect(parsePresets(mixed).map((preset) => preset.name)).toEqual(["Good"]);
    expect(parsePresets(mixed)[0]?.settings.iso).toBe(400);
  });
});
