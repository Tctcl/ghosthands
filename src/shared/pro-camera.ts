import { z } from "zod";

/**
 * What the camera program on the phone, the main process, agents and the window say to each other about
 * lenses and settings. The program is `ProCameraServer` in resources/dual-camera.dex; docs/design/pro-camera.md
 * describes the wire.
 */

const range = z.tuple([z.number(), z.number()]).readonly();
const size = z.object({ width: z.number().int().positive(), height: z.number().int().positive() }).readonly();

/** A lens id: a camera id, or "camera:physical" for one lens inside a logical camera, such as "0:5". */
export const lensIdSchema = z.string().regex(/^\d{1,4}(?::\d{1,4})?$/);

export const WHITE_BALANCE_PRESETS = ["auto", "incandescent", "fluorescent", "warm-fluorescent", "daylight", "cloudy", "twilight", "shade"] as const;
export const STABILIZATION_MODES = ["off", "optical", "video", "strong"] as const;
export const PROCESSING_MODES = ["off", "fast", "high"] as const;

export const lensSchema = z
  .object({
    id: lensIdSchema,
    facing: z.enum(["front", "back", "external"]),
    /** The logical camera that switches lenses by itself while zooming. */
    automatic: z.boolean(),
    /** Focal length as on a 35 mm camera, 0 when the phone doesn't say. */
    equivalentMm: z.number().nonnegative(),
    aperture: z.number().nonnegative(),
    zoom: range,
    /** Missing when the lens has no manual exposure. */
    iso: range.optional(),
    /** Nanoseconds. */
    shutterNs: range.optional(),
    ev: z.object({ min: z.number(), max: z.number(), step: z.number().positive() }).optional(),
    /** The nearest focus in dioptres (1 / metres). 0 is a fixed focus. */
    nearestFocus: z.number().nonnegative(),
    focusPoint: z.boolean(),
    whiteBalance: z.array(z.enum(WHITE_BALANCE_PRESETS)).readonly(),
    /** Whether a colour temperature in kelvin can be set. */
    kelvin: z.boolean(),
    stabilization: z.array(z.enum(STABILIZATION_MODES)).readonly(),
    processing: z.array(z.enum(PROCESSING_MODES)).readonly(),
    /** 0 without a light, 1 for on and off, more for brightness steps. */
    torchLevels: z.number().int().nonnegative(),
    /** Whether RAW (DNG) photos work. */
    raw: z.boolean(),
    video: z.array(z.object({ width: z.number().int().positive(), height: z.number().int().positive(), maxFps: z.number().positive() }).readonly()).readonly(),
    photo: z.array(size).readonly(),
  })
  .readonly();
export type Lens = z.infer<typeof lensSchema>;

/** Every setting. A change names only what it changes; "auto" hands a value back to the phone. */
export const proSettingsSchema = z
  .object({
    lens: lensIdSchema,
    width: z.number().int().min(160).max(7680),
    height: z.number().int().min(120).max(4320),
    fps: z.number().int().min(1).max(240),
    /** Bits a second. */
    bitRate: z.number().int().min(500_000).max(200_000_000),
    zoom: z.number().min(0.1).max(200),
    iso: z.union([z.literal("auto"), z.number().int().min(1).max(1_000_000)]),
    shutterNs: z.union([z.literal("auto"), z.number().int().min(1_000).max(60_000_000_000)]),
    ev: z.number().min(-20).max(20),
    /** "auto" follows the scene, a number is a fixed distance in dioptres, a point is a fraction of the picture. */
    focus: z.union([
      z.literal("auto"),
      z.number().min(0).max(100),
      z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) }).strict(),
    ]),
    whiteBalance: z.union([z.enum(WHITE_BALANCE_PRESETS), z.number().int().min(2_000).max(10_000)]),
    /** 0 is off. */
    torch: z.number().int().min(0).max(1_000),
    stabilization: z.enum(STABILIZATION_MODES),
    lockExposure: z.boolean(),
    lockWhiteBalance: z.boolean(),
    noiseReduction: z.enum(PROCESSING_MODES),
    sharpening: z.enum(PROCESSING_MODES),
  })
  .strict();
export type ProSettings = Readonly<z.infer<typeof proSettingsSchema>>;
export const proChangeSchema = proSettingsSchema.partial().strict();
export type ProChange = Readonly<z.infer<typeof proChangeSchema>>;

export const DEFAULT_PRO_SETTINGS: ProSettings = {
  lens: "0",
  width: 1920,
  height: 1080,
  fps: 30,
  bitRate: 16_000_000,
  zoom: 1,
  iso: "auto",
  shutterNs: "auto",
  ev: 0,
  focus: "auto",
  whiteBalance: "auto",
  torch: 0,
  stabilization: "off",
  lockExposure: false,
  lockWhiteBalance: false,
  noiseReduction: "fast",
  sharpening: "fast",
};

/** Changing one of these opens the stream again. Everything else changes from one picture to the next. */
export const RESTART_SETTINGS = ["lens", "width", "height", "fps", "bitRate"] as const satisfies readonly (keyof ProSettings)[];

/** How far a picture has to be turned clockwise to stand upright. */
export const pictureTurnSchema = z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]);
export type PictureTurn = z.infer<typeof pictureTurnSchema>;

/** The size of a picture after turning it. */
export function turnedSize(
  width: number,
  height: number,
  turn: PictureTurn,
): { readonly width: number; readonly height: number } {
  return turn === 90 || turn === 270 ? { width: height, height: width } : { width, height };
}

/** What the sensor did in the newest picture, sent about four times a second. */
export const measuredSchema = z
  .object({
    /** The lens in use, which the automatic camera picks by itself. */
    lens: lensIdSchema,
    iso: z.number().nonnegative(),
    shutterNs: z.number().nonnegative(),
    aperture: z.number().nonnegative(),
    focus: z.number().nonnegative(),
    focusState: z.enum(["idle", "searching", "focused", "failed"]),
    zoom: z.number().positive(),
    /** How far the video has to be turned clockwise to stand upright. Photos are saved upright already. */
    rotation: pictureTurnSchema.default(0),
  })
  .readonly();
export type Measured = z.infer<typeof measuredSchema>;

export const photoRequestSchema = z
  .object({
    format: z.enum(["jpeg", "raw", "both"]).default("jpeg"),
    quality: z.number().int().min(1).max(100).default(95),
    /** Pictures in a row. */
    count: z.number().int().min(1).max(10).default(1),
    /** One picture for each of these exposures, for HDR. Not together with count. */
    bracket: z.array(z.number().min(-6).max(6)).min(2).max(7).optional(),
    flash: z.boolean().default(false),
  })
  .strict()
  .refine((value) => value.bracket === undefined || value.count === 1, { message: "Use count or bracket, not both.", path: ["bracket"] });
export type PhotoRequest = z.infer<typeof photoRequestSchema>;

export const photoTakenSchema = z.object({
  format: z.enum(["jpeg", "raw"]),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  iso: z.number().nonnegative(),
  shutterNs: z.number().nonnegative(),
  aperture: z.number().nonnegative(),
  equivalentMm: z.number().nonnegative(),
  ev: z.number(),
  bytes: z.number().int().positive(),
});
export type PhotoTaken = Readonly<z.infer<typeof photoTakenSchema>>;

/** Lines the PC sends on the control socket. */
export type ProCommand =
  | { readonly id: number; readonly do: "set"; readonly change: ProChange }
  | { readonly id: number; readonly do: "photo"; readonly photo: PhotoRequest };

/** Lines the phone sends on the control socket. */
export const proAnswerSchema = z.union([
  /** An answer to a command. `settings` are all settings as they are now, after limiting them to the lens. */
  z.object({ id: z.number().int(), ok: z.literal(true), settings: proSettingsSchema.optional() }),
  z.object({ id: z.number().int(), ok: z.literal(false), error: z.string().max(500) }),
  z.object({ event: z.literal("measured"), measured: measuredSchema }),
  /** The next message is the picture itself. */
  z.object({ event: z.literal("photo"), id: z.number().int(), index: z.number().int().nonnegative(), of: z.number().int().positive(), photo: photoTakenSchema }),
]);
export type ProAnswer = z.infer<typeof proAnswerSchema>;

function clamp(value: number, [low, high]: readonly [number, number]): number {
  return Math.min(high, Math.max(low, value));
}

/** Limits settings to what a lens can do, the same way the phone does. */
export function fitSettings(settings: ProSettings, lens: Lens): ProSettings {
  const largest = lens.video[0];
  const known = lens.video.find((entry) => entry.width === settings.width && entry.height === settings.height) ?? largest;
  const auto = settings.iso === "auto" || settings.shutterNs === "auto";
  return {
    ...settings,
    lens: lens.id,
    width: known?.width ?? settings.width,
    height: known?.height ?? settings.height,
    fps: known === undefined ? settings.fps : Math.max(1, Math.min(settings.fps, Math.floor(known.maxFps))),
    zoom: clamp(settings.zoom, lens.zoom),
    iso: settings.iso === "auto" || lens.iso === undefined ? "auto" : Math.round(clamp(settings.iso, lens.iso)),
    shutterNs: settings.shutterNs === "auto" || lens.shutterNs === undefined ? "auto" : Math.round(clamp(settings.shutterNs, lens.shutterNs)),
    // With both set by hand there is nothing left to correct.
    ev: !auto || lens.ev === undefined ? 0 : clamp(settings.ev, [lens.ev.min, lens.ev.max]),
    focus:
      typeof settings.focus === "number"
        ? lens.nearestFocus === 0 ? "auto" : clamp(settings.focus, [0, lens.nearestFocus])
        : typeof settings.focus === "object" && !lens.focusPoint ? "auto" : settings.focus,
    whiteBalance:
      typeof settings.whiteBalance === "number"
        ? lens.kelvin ? settings.whiteBalance : "auto"
        : lens.whiteBalance.includes(settings.whiteBalance) ? settings.whiteBalance : "auto",
    torch: Math.min(settings.torch, lens.torchLevels),
    stabilization: lens.stabilization.includes(settings.stabilization) ? settings.stabilization : "off",
    noiseReduction: lens.processing.includes(settings.noiseReduction) ? settings.noiseReduction : "fast",
    sharpening: lens.processing.includes(settings.sharpening) ? settings.sharpening : "fast",
  };
}

/** Limits a partial change to the lens, including the frame rate that fits its size. */
export function fitChange(change: ProChange, current: ProSettings, lens: Lens): ProChange {
  const defined = Object.fromEntries(Object.entries(change).filter(([, value]) => value !== undefined));
  const merged = proSettingsSchema.parse({ ...current, ...defined, lens: change.lens ?? current.lens });
  const fitted = fitSettings(merged, lens);
  const next: Record<string, unknown> = {};
  for (const key of Object.keys(change) as (keyof ProChange)[]) {
    if (change[key] !== undefined) next[key] = fitted[key];
  }
  if (change.lens !== undefined || change.width !== undefined || change.height !== undefined) {
    next["lens"] = fitted.lens;
    next["width"] = fitted.width;
    next["height"] = fitted.height;
    next["fps"] = fitted.fps;
  } else if (change.fps !== undefined) {
    next["fps"] = fitted.fps;
  }
  return proChangeSchema.parse(next);
}

/** "1/250 s", "0.5 s" or "2 s". */
export function shutterText(ns: number): string {
  const seconds = ns / 1_000_000_000;
  if (seconds >= 0.3) return `${Number(seconds.toFixed(1))} s`;
  return `1/${Math.round(1 / seconds)} s`;
}

/** "0.5x", "1x" or "5x": a lens next to the main one on its side, which is the automatic camera's own focal length. */
export function lensFactor(lens: Lens, lenses: readonly Lens[]): number {
  const main = lenses.find((other) => other.facing === lens.facing && other.automatic) ?? lenses.find((other) => other.facing === lens.facing);
  if (main === undefined || main.equivalentMm === 0 || lens.equivalentMm === 0) return 1;
  const factor = lens.equivalentMm / main.equivalentMm;
  return factor < 1 ? Math.round(factor * 10) / 10 : Math.round(factor);
}
