import {
  DEFAULT_PRO_SETTINGS,
  fitSettings,
  proSettingsSchema,
  type Lens,
  type ProChange,
  type ProSettings,
} from "../../../shared/pro-camera.js";

export const CAMERA_PRESETS_STORAGE_KEY = "ghosthands.cameraPresets";
export const MAX_PRESET_NAME = 60;
export const MAX_PRESETS = 50;

export interface CameraPreset {
  readonly name: string;
  readonly settings: ProSettings;
}

export interface BuiltinPreset {
  readonly name: string;
  readonly change: ProChange;
}

const SECOND = 1_000_000_000;

/** Ready-made looks. Lens limits clamp what a lens can't do. */
export const BUILTIN_PRESETS: readonly BuiltinPreset[] = [
  {
    name: "Product",
    change: {
      iso: 100,
      shutterNs: "auto",
      ev: 0,
      focus: 2,
      whiteBalance: "daylight",
      zoom: 1,
      torch: 0,
      stabilization: "off",
      lockExposure: false,
      lockWhiteBalance: false,
      noiseReduction: "high",
      sharpening: "high",
    },
  },
  {
    name: "Portrait",
    change: {
      iso: "auto",
      shutterNs: Math.round(SECOND / 125),
      ev: 0.3,
      focus: 1.5,
      whiteBalance: "cloudy",
      zoom: 2,
      torch: 0,
      stabilization: "off",
      lockExposure: false,
      lockWhiteBalance: false,
      noiseReduction: "high",
      sharpening: "fast",
    },
  },
  {
    name: "Night",
    change: {
      iso: "auto",
      shutterNs: Math.round(SECOND / 15),
      ev: 0,
      focus: "auto",
      whiteBalance: 3800,
      zoom: 1,
      torch: 0,
      stabilization: "strong",
      lockExposure: false,
      lockWhiteBalance: false,
      noiseReduction: "high",
      sharpening: "fast",
    },
  },
  {
    name: "Moving",
    change: {
      iso: "auto",
      shutterNs: 1_000_000,
      ev: 0,
      focus: "auto",
      whiteBalance: "auto",
      zoom: 1,
      torch: 0,
      stabilization: "optical",
      lockExposure: false,
      lockWhiteBalance: false,
      noiseReduction: "fast",
      sharpening: "fast",
    },
  },
  {
    name: "Document",
    change: {
      iso: "auto",
      shutterNs: Math.round(SECOND / 60),
      ev: 0.7,
      focus: 5,
      whiteBalance: "daylight",
      zoom: 1,
      torch: 1,
      stabilization: "off",
      lockExposure: false,
      lockWhiteBalance: false,
      noiseReduction: "high",
      sharpening: "high",
    },
  },
];

function mergeChange(base: ProSettings, change: ProChange): ProSettings {
  return {
    lens: change.lens ?? base.lens,
    width: change.width ?? base.width,
    height: change.height ?? base.height,
    fps: change.fps ?? base.fps,
    bitRate: change.bitRate ?? base.bitRate,
    zoom: change.zoom ?? base.zoom,
    iso: change.iso ?? base.iso,
    shutterNs: change.shutterNs ?? base.shutterNs,
    ev: change.ev ?? base.ev,
    focus: change.focus ?? base.focus,
    whiteBalance: change.whiteBalance ?? base.whiteBalance,
    torch: change.torch ?? base.torch,
    stabilization: change.stabilization ?? base.stabilization,
    lockExposure: change.lockExposure ?? base.lockExposure,
    lockWhiteBalance: change.lockWhiteBalance ?? base.lockWhiteBalance,
    noiseReduction: change.noiseReduction ?? base.noiseReduction,
    sharpening: change.sharpening ?? base.sharpening,
  };
}

/** Everything back to automatic, keeping the lens the user picked and fitting the rest to it. */
export function resetSettings(lens: Lens, current: ProSettings): ProSettings {
  return fitSettings({ ...DEFAULT_PRO_SETTINGS, lens: current.lens }, lens);
}

/** Applies a ready-made look to the current settings and limits it to the lens. */
export function applyBuiltinPreset(preset: BuiltinPreset, current: ProSettings, lens: Lens): ProSettings {
  return fitSettings(mergeChange({ ...current, lens: lens.id }, preset.change), lens);
}

/** Applies a saved preset to the lens that is in use now. */
export function applySavedPreset(preset: CameraPreset, lens: Lens): ProSettings {
  return fitSettings({ ...preset.settings, lens: lens.id }, lens);
}

function cleanName(name: string): string | undefined {
  const trimmed = name.trim().slice(0, MAX_PRESET_NAME);
  return trimmed === "" ? undefined : trimmed;
}

export function parsePresets(raw: string | null | undefined): readonly CameraPreset[] {
  if (raw === null || raw === undefined) return [];
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(value)) return [];
  const presets: CameraPreset[] = [];
  for (const entry of value) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
    const record = entry as Record<string, unknown>;
    if (typeof record["name"] !== "string") continue;
    const name = cleanName(record["name"]);
    if (name === undefined) continue;
    const parsed = proSettingsSchema.safeParse(record["settings"]);
    if (!parsed.success) continue;
    if (presets.some((preset) => preset.name === name)) continue;
    presets.push({ name, settings: parsed.data });
    if (presets.length >= MAX_PRESETS) break;
  }
  return presets;
}

export function loadPresets(storage: Pick<Storage, "getItem"> | undefined): readonly CameraPreset[] {
  try {
    return parsePresets(storage?.getItem(CAMERA_PRESETS_STORAGE_KEY));
  } catch {
    return [];
  }
}

export function savePresets(storage: Pick<Storage, "setItem"> | undefined, presets: readonly CameraPreset[]): void {
  try {
    storage?.setItem(CAMERA_PRESETS_STORAGE_KEY, JSON.stringify(presets));
  } catch {
    // Storage can be unavailable; the presets still work for this window.
  }
}

/** Adds the preset, replacing one with the same name. */
export function upsertPreset(
  presets: readonly CameraPreset[],
  name: string,
  settings: ProSettings,
): readonly CameraPreset[] {
  const cleaned = cleanName(name);
  if (cleaned === undefined) return presets;
  const next = presets.filter((preset) => preset.name !== cleaned);
  next.unshift({ name: cleaned, settings });
  return next.slice(0, MAX_PRESETS);
}

export function removePreset(presets: readonly CameraPreset[], name: string): readonly CameraPreset[] {
  return presets.filter((preset) => preset.name !== name);
}
