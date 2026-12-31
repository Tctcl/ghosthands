import { describe, expect, it } from "vitest";
import { lensSchema, type Lens } from "../pro-camera.js";
import {
  cameraProFieldSchemas,
  describeLens,
  describeProSettings,
  friendlyToProChange,
  hasProSettings,
  parseBitrate,
  parseFocus,
  parseShutterNs,
  resolveLensInput,
} from "./camera.js";
import { DEFAULT_PRO_SETTINGS } from "../pro-camera.js";

const MAIN: Lens = lensSchema.parse({
  id: "0",
  facing: "back",
  automatic: true,
  equivalentMm: 24,
  aperture: 1.85,
  zoom: [0.55, 30],
  iso: [48, 1142],
  shutterNs: [26_503, 8_310_343_667],
  ev: { min: -4, max: 4, step: 1 / 6 },
  nearestFocus: 9.5,
  focusPoint: true,
  whiteBalance: ["auto", "daylight"],
  kelvin: true,
  stabilization: ["off", "optical"],
  processing: ["fast", "high"],
  torchLevels: 1,
  raw: true,
  video: [{ width: 3840, height: 2160, maxFps: 60 }],
  photo: [{ width: 4080, height: 3072 }],
});
const ULTRA: Lens = { ...MAIN, id: "0:3", automatic: false, equivalentMm: 13, aperture: 2.2 };
const TELE: Lens = { ...MAIN, id: "0:5", automatic: false, equivalentMm: 118, aperture: 3.5 };
const FRONT: Lens = { ...MAIN, id: "1", facing: "front", automatic: true, equivalentMm: 24 };
const LENSES = [MAIN, ULTRA, TELE, FRONT];

describe("friendly camera settings", () => {
  it("converts photographer units into pro camera values", () => {
    expect(parseShutterNs("1/250")).toBe(4_000_000);
    expect(parseShutterNs(0.5)).toBe(500_000_000);
    expect(parseShutterNs("2 s")).toBe(2_000_000_000);
    expect(parseShutterNs("auto")).toBe("auto");
    expect(parseFocus(0.5)).toBe(2);
    expect(parseFocus([0.25, 0.75])).toEqual({ x: 0.25, y: 0.75 });
    expect(parseBitrate(16)).toBe(16_000_000);
    expect(parseBitrate(16_000_000)).toBe(16_000_000);
    expect(parseBitrate("8 Mbps")).toBe(8_000_000);
    expect(parseBitrate("16000000")).toBe(16_000_000);
  });

  it("resolves lens ids, factors and front", () => {
    expect(resolveLensInput("5x", LENSES, { facing: "back" }).id).toBe("0:5");
    expect(resolveLensInput("0.5x", LENSES, { currentLens: "0:5" }).id).toBe("0:3");
    expect(resolveLensInput("front", LENSES).id).toBe("1");
    expect(resolveLensInput("auto", LENSES, { currentLens: "0:5" }).id).toBe("0");
    expect(resolveLensInput("0:3", LENSES).id).toBe("0:3");
    expect(() => resolveLensInput("10x", LENSES, { facing: "back" })).toThrow(/no 10x lens/);
  });

  it("builds a strict pro change and validates friendly inputs", () => {
    const change = friendlyToProChange(
      {
        lens: "5x",
        iso: 200,
        shutter: "1/250",
        ev: 0.3,
        focus: 0.5,
        white_balance: 5600,
        torch: true,
        stabilization: "optical",
        size: "3840x2160",
        fps: 60,
        bitrate: "16Mbps",
        locks: ["exposure"],
        noise_reduction: "high",
        sharpening: "off",
      },
      { lenses: LENSES, currentLens: "0" },
    );
    expect(change).toEqual({
      lens: "0:5",
      iso: 200,
      shutterNs: 4_000_000,
      ev: 0.3,
      focus: 2,
      whiteBalance: 5600,
      torch: 1,
      stabilization: "optical",
      width: 3840,
      height: 2160,
      fps: 60,
      bitRate: 16_000_000,
      lockExposure: true,
      lockWhiteBalance: false,
      noiseReduction: "high",
      sharpening: "off",
    });
    expect(hasProSettings({ iso: 100 })).toBe(true);
    expect(hasProSettings({ fps: 30 })).toBe(false);
    expect(cameraProFieldSchemas.shutter.safeParse("1/0").success).toBe(false);
    expect(cameraProFieldSchemas.size.safeParse("10x10").success).toBe(false);
  });

  it("describes lenses and settings in photographer terms", () => {
    expect(describeLens(TELE, LENSES)).toContain("5x tele (0:5, back), 118 mm, f/3.5");
    expect(describeLens(TELE, LENSES)).toContain("ISO 48 to 1142");
    expect(describeLens(TELE, LENSES)).toContain("RAW");
    const settings = { ...DEFAULT_PRO_SETTINGS, lens: "0:5", iso: 200, shutterNs: 4_000_000, focus: 2, whiteBalance: 5600 };
    const lines = describeProSettings(settings, LENSES, {
      lens: "0:5",
      iso: 100,
      shutterNs: 4_000_000,
      aperture: 3.5,
      focus: 2,
      focusState: "focused",
      zoom: 1,
      rotation: 0,
    });
    expect(lines[0]).toContain("5x tele");
    expect(lines[1]).toContain("ISO 200");
    expect(lines[1]).toContain("1/250 s");
    expect(lines[1]).toContain("0.5 m");
    expect(lines[2]).toContain("Measured");
  });
});
