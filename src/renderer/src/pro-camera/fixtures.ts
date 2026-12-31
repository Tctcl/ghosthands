import {
  DEFAULT_PRO_SETTINGS,
  type Lens,
  type Measured,
  type ProSettings,
} from "../../../shared/pro-camera.js";

export function makeLens(overrides: Partial<Lens> = {}): Lens {
  return {
    id: "0",
    facing: "back",
    automatic: true,
    equivalentMm: 24,
    aperture: 1.68,
    zoom: [1, 10],
    iso: [100, 6400],
    shutterNs: [125_000, 1_000_000_000],
    ev: { min: -2, max: 2, step: 0.1 },
    nearestFocus: 10,
    focusPoint: true,
    whiteBalance: ["auto", "daylight", "cloudy"],
    kelvin: true,
    stabilization: ["off", "optical", "strong"],
    processing: ["off", "fast", "high"],
    torchLevels: 3,
    raw: true,
    video: [{ width: 1920, height: 1080, maxFps: 60 }],
    photo: [{ width: 4080, height: 3072 }],
    ...overrides,
  };
}

export const BACK_LENSES: readonly Lens[] = [
  makeLens(),
  makeLens({ id: "0:5", automatic: false, equivalentMm: 12 }),
  makeLens({ id: "0:6", automatic: false, equivalentMm: 48 }),
  makeLens({ id: "0:7", automatic: false, equivalentMm: 120 }),
];

export const FRONT_LENS: Lens = makeLens({ id: "1", facing: "front", equivalentMm: 24, raw: false });

export function makeSettings(overrides: Partial<ProSettings> = {}): ProSettings {
  return { ...DEFAULT_PRO_SETTINGS, ...overrides };
}

export function makeMeasured(overrides: Partial<Measured> = {}): Measured {
  return {
    lens: "0",
    iso: 400,
    shutterNs: 8_000_000,
    aperture: 1.68,
    focus: 2,
    focusState: "focused",
    zoom: 1,
    rotation: 0,
    ...overrides,
  };
}
