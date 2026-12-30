import { describe, expect, it } from "vitest";
import {
  DEFAULT_PRO_SETTINGS,
  fitChange,
  fitSettings,
  lensFactor,
  lensSchema,
  photoRequestSchema,
  proChangeSchema,
  shutterText,
  turnedSize,
  type Lens,
} from "./pro-camera.js";

const main: Lens = lensSchema.parse({
  id: "0", facing: "back", automatic: true, equivalentMm: 24, aperture: 1.85, zoom: [0.55, 30],
  iso: [48, 1142], shutterNs: [26_503, 8_310_343_667], ev: { min: -4, max: 4, step: 1 / 6 }, nearestFocus: 9.5, focusPoint: true,
  whiteBalance: ["auto", "daylight"], kelvin: true, stabilization: ["off", "optical"], processing: ["fast", "high"], torchLevels: 1, raw: true,
  video: [{ width: 3840, height: 2160, maxFps: 60 }, { width: 1920, height: 1080, maxFps: 60 }], photo: [{ width: 4080, height: 3072 }],
});
const simple: Lens = { ...main, id: "0:3", automatic: false, equivalentMm: 13, iso: undefined, shutterNs: undefined, ev: undefined, nearestFocus: 0, focusPoint: false, kelvin: false, torchLevels: 0 };

describe("pro camera settings", () => {
  it("limits settings to the lens", () => {
    const fitted = fitSettings({ ...DEFAULT_PRO_SETTINGS, width: 1234, fps: 120, iso: 99_999, shutterNs: 1_000, ev: 2, zoom: 90, focus: 50, torch: 9, stabilization: "strong", noiseReduction: "off" }, main);
    expect(fitted).toMatchObject({ width: 3840, height: 2160, fps: 60, iso: 1142, shutterNs: 26_503, ev: 0, zoom: 30, focus: 9.5, torch: 1, stabilization: "off", noiseReduction: "fast" });
  });

  it("falls back to automatic where a lens can't be set by hand", () => {
    const fitted = fitSettings({ ...DEFAULT_PRO_SETTINGS, iso: 200, shutterNs: 1_000_000, focus: { x: 0.5, y: 0.5 }, whiteBalance: 5_600 }, simple);
    expect(fitted).toMatchObject({ lens: "0:3", iso: "auto", shutterNs: "auto", focus: "auto", whiteBalance: "auto", torch: 0 });
  });

  it("keeps the exposure correction while one of ISO and shutter is automatic", () => {
    expect(fitSettings({ ...DEFAULT_PRO_SETTINGS, iso: 100, ev: 1.5 }, main).ev).toBe(1.5);
  });

  it("fits the frame rate to the chosen size like the phone does", () => {
    const lens: Lens = {
      ...main,
      video: [
        { width: 3840, height: 2160, maxFps: 60 },
        { width: 1920, height: 1080, maxFps: 29.97 },
      ],
    };
    const fitted = fitSettings({ ...DEFAULT_PRO_SETTINGS, width: 1920, height: 1080, fps: 60 }, lens);
    expect(fitted).toMatchObject({ width: 1920, height: 1080, fps: 29 });
    const change = fitChange({ width: 1920, height: 1080, fps: 60 }, { ...DEFAULT_PRO_SETTINGS, lens: "0" }, lens);
    expect(change).toMatchObject({ lens: "0", width: 1920, height: 1080, fps: 29 });
    expect(fitChange({ fps: 60 }, { ...DEFAULT_PRO_SETTINGS, width: 1920, height: 1080, lens: "0" }, lens)).toEqual({
      fps: 29,
    });
  });

  it("names shutter times and lenses the way photographers do", () => {
    expect([4_000_000, 500_000_000, 2_000_000_000].map(shutterText)).toEqual(["1/250 s", "0.5 s", "2 s"]);
    expect([lensFactor(simple, [main, simple]), lensFactor(main, [main, simple]), lensFactor({ ...main, id: "0:4", automatic: false, equivalentMm: 118 }, [main])]).toEqual([0.5, 1, 5]);
  });

  it("refuses unknown settings and a burst with a bracket", () => {
    expect(proChangeSchema.safeParse({ iso: "auto", magic: 1 }).success).toBe(false);
    expect(proChangeSchema.safeParse({ lens: "0:5; rm" }).success).toBe(false);
    expect(photoRequestSchema.safeParse({ count: 3, bracket: [-1, 1] }).success).toBe(false);
  });

  it("swaps the picture size for sideways turns", () => {
    expect(turnedSize(1920, 1080, 0)).toEqual({ width: 1920, height: 1080 });
    expect(turnedSize(1920, 1080, 90)).toEqual({ width: 1080, height: 1920 });
    expect(turnedSize(1920, 1080, 180)).toEqual({ width: 1920, height: 1080 });
    expect(turnedSize(1920, 1080, 270)).toEqual({ width: 1080, height: 1920 });
  });
});
