import { z } from "zod";
import {
  PROCESSING_MODES,
  STABILIZATION_MODES,
  WHITE_BALANCE_PRESETS,
  lensFactor,
  lensIdSchema,
  proChangeSchema,
  shutterText,
  type Lens,
  type Measured,
  type ProChange,
  type ProSettings,
} from "../pro-camera.js";
import type { CameraFacing } from "../camera.js";

export const shutterInputSchema = z.union([
  z.literal("auto"),
  z.number().finite().positive().max(60),
  z
    .string()
    .trim()
    .regex(
      /^(?:auto|1\/(?:[1-9]\d*(?:\.\d+)?|0\.\d*[1-9]\d*)|\d+(?:\.\d+)?\s*s?)$/i,
      'a shutter time such as "1/250", seconds such as 0.5, or "auto"',
    ),
]);

export const focusInputSchema = z.union([
  z.literal("auto"),
  z.number().finite().min(0.01).max(100),
  z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]),
]);

const whiteBalanceStringSchema = z
  .string()
  .trim()
  .regex(/^(?:[a-z-]+|\d{4,5}\s*k?)$/i, "a white balance preset or a colour temperature such as 5600");

export const whiteBalanceInputSchema = z.union([
  z.enum(WHITE_BALANCE_PRESETS),
  z.number().int().min(2_000).max(10_000),
  whiteBalanceStringSchema,
]);

export const sizeInputSchema = z
  .string()
  .trim()
  .regex(/^\d{3,4}x\d{3,4}$/i, 'a size such as "1920x1080"')
  .refine((value) => {
    const size = parseSize(value);
    return size !== undefined && size.width >= 160 && size.width <= 7680 && size.height >= 120 && size.height <= 4320;
  }, "a video size between 160x120 and 7680x4320");

export const bitrateInputSchema = z
  .union([
    z.number().finite().positive().max(200_000_000),
    z.string().trim().regex(/^\d+(?:\.\d+)?\s*(?:kbps|kb\/s|k|mbps|mb\/s|mb|m|mbit\/s|bps|b)?$/i),
  ])
  .refine((value) => {
    const bits = parseBitrate(value);
    return bits !== undefined && bits >= 500_000 && bits <= 200_000_000;
  }, "a bitrate between 0.5 and 200 Mbps");

export const torchInputSchema = z.union([z.boolean(), z.number().int().min(0).max(1_000)]);

export const locksInputSchema = z.union([
  z.array(z.enum(["exposure", "white_balance"])).max(2),
  z
    .object({
      exposure: z.boolean().optional(),
      white_balance: z.boolean().optional(),
    })
    .strict(),
]);

export const lensInputSchema = z
  .string()
  .trim()
  .min(1)
  .max(32)
  .regex(
    /^(?:\d{1,4}(?::\d{1,4})?|auto|front|back|\d+(?:\.\d+)?x)$/i,
    "a lens id, auto, front, back, or a zoom such as 0.5x, 1x or 5x",
  );

export const cameraProFieldSchemas = {
  lens: lensInputSchema.optional(),
  zoom: z.number().finite().min(0.1).max(200).optional(),
  iso: z.union([z.literal("auto"), z.number().int().min(1).max(1_000_000)]).optional(),
  shutter: shutterInputSchema.optional(),
  ev: z.number().finite().min(-20).max(20).optional(),
  focus: focusInputSchema.optional(),
  white_balance: whiteBalanceInputSchema.optional(),
  torch: torchInputSchema.optional(),
  stabilization: z.enum(STABILIZATION_MODES).optional(),
  size: sizeInputSchema.optional(),
  fps: z.number().int().min(1).max(240).optional(),
  bitrate: bitrateInputSchema.optional(),
  locks: locksInputSchema.optional(),
  noise_reduction: z.enum(PROCESSING_MODES).optional(),
  sharpening: z.enum(PROCESSING_MODES).optional(),
} as const;

export interface FriendlyCameraSettings {
  readonly lens?: string | undefined;
  readonly zoom?: number | undefined;
  readonly iso?: number | "auto" | undefined;
  readonly shutter?: string | number | "auto" | undefined;
  readonly ev?: number | undefined;
  readonly focus?: "auto" | number | readonly [number, number] | undefined;
  readonly white_balance?: string | number | undefined;
  readonly torch?: boolean | number | undefined;
  readonly stabilization?: (typeof STABILIZATION_MODES)[number] | undefined;
  readonly size?: string | undefined;
  readonly fps?: number | undefined;
  readonly bitrate?: number | string | undefined;
  readonly locks?:
    | readonly ("exposure" | "white_balance")[]
    | { readonly exposure?: boolean | undefined; readonly white_balance?: boolean | undefined }
    | undefined;
  readonly noise_reduction?: (typeof PROCESSING_MODES)[number] | undefined;
  readonly sharpening?: (typeof PROCESSING_MODES)[number] | undefined;
}

/** Fields that ask for the pro camera when start_camera gets them. */
export const PRO_START_FIELDS = [
  "lens",
  "zoom",
  "iso",
  "shutter",
  "ev",
  "focus",
  "white_balance",
  "torch",
  "stabilization",
  "size",
  "bitrate",
  "locks",
  "noise_reduction",
  "sharpening",
] as const;

export function hasProSettings(input: FriendlyCameraSettings): boolean {
  return PRO_START_FIELDS.some((key) => input[key] !== undefined);
}

export function parseShutterNs(value: string | number | "auto"): number | "auto" {
  if (value === "auto") return "auto";
  let seconds: number;
  if (typeof value === "number") {
    seconds = value;
  } else {
    const text = value.trim().toLowerCase();
    if (text === "auto") return "auto";
    const fraction = /^1\/(\d+(?:\.\d+)?)$/.exec(text);
    if (fraction?.[1] !== undefined) seconds = 1 / Number(fraction[1]);
    else seconds = Number(text.replace(/s$/, "").trim());
  }
  const ns = Math.round(seconds * 1_000_000_000);
  if (!Number.isFinite(ns)) throw new Error('The shutter must be "auto", a fraction like 1/250, or seconds like 0.5.');
  return Math.min(60_000_000_000, Math.max(1_000, ns));
}

export function parseFocus(value: "auto" | number | readonly [number, number]): "auto" | number | { x: number; y: number } {
  if (value === "auto") return "auto";
  if (typeof value === "number") return Math.min(100, Math.max(0, 1 / value));
  const [x, y] = value;
  return { x, y };
}

export function parseWhiteBalance(value: string | number): (typeof WHITE_BALANCE_PRESETS)[number] | number {
  if (typeof value === "number") return Math.round(Math.min(10_000, Math.max(2_000, value)));
  const text = value.trim().toLowerCase();
  if ((WHITE_BALANCE_PRESETS as readonly string[]).includes(text)) {
    return text as (typeof WHITE_BALANCE_PRESETS)[number];
  }
  const kelvin = Number(text.replace(/k$/, "").trim());
  if (!Number.isFinite(kelvin)) throw new Error(`Unknown white balance ${value}. Use a preset or a kelvin value such as 5600.`);
  return Math.round(Math.min(10_000, Math.max(2_000, kelvin)));
}

export function parseSize(value: string): { readonly width: number; readonly height: number } | undefined {
  const match = /^(\d{3,4})x(\d{3,4})$/i.exec(value.trim());
  if (match?.[1] === undefined || match[2] === undefined) return undefined;
  return { width: Number(match[1]), height: Number(match[2]) };
}

export function parseBitrate(value: number | string): number | undefined {
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value <= 0) return undefined;
    return Math.round(value >= 500_000 ? value : value * 1_000_000);
  }
  const text = value.trim().toLowerCase();
  const match = /^(\d+(?:\.\d+)?)\s*([a-z/]*)$/.exec(text);
  if (match?.[1] === undefined) return undefined;
  const amount = Number(match[1]);
  if (!Number.isFinite(amount)) return undefined;
  const unit = match[2] ?? "";
  let bits: number;
  if (unit === "kbps" || unit === "kb/s" || unit === "k") bits = amount * 1_000;
  else if (unit === "mbps" || unit === "mb/s" || unit === "mb" || unit === "m" || unit === "mbit/s") bits = amount * 1_000_000;
  else if (unit === "bps" || unit === "b") bits = amount;
  else bits = amount >= 500_000 ? amount : amount * 1_000_000;
  const rounded = Math.round(bits);
  if (rounded < 500_000 || rounded > 200_000_000) return undefined;
  return rounded;
}

export function parseTorch(value: boolean | number): number {
  if (typeof value === "boolean") return value ? 1 : 0;
  return Math.min(1_000, Math.max(0, Math.round(value)));
}

export function parseLocks(
  value:
    | readonly ("exposure" | "white_balance")[]
    | { readonly exposure?: boolean | undefined; readonly white_balance?: boolean | undefined },
): { readonly lockExposure?: boolean; readonly lockWhiteBalance?: boolean } {
  if (Array.isArray(value)) {
    return {
      lockExposure: value.includes("exposure"),
      lockWhiteBalance: value.includes("white_balance"),
    };
  }
  const object = value as { readonly exposure?: boolean | undefined; readonly white_balance?: boolean | undefined };
  return {
    ...(object.exposure === undefined ? {} : { lockExposure: object.exposure }),
    ...(object.white_balance === undefined ? {} : { lockWhiteBalance: object.white_balance }),
  };
}

function sideFacing(lens: Lens): CameraFacing {
  return lens.facing === "front" ? "front" : "back";
}

export function resolveLensInput(
  wanted: string,
  lenses: readonly Lens[],
  options: { readonly currentLens?: string | undefined; readonly facing?: CameraFacing | undefined } = {},
): Lens {
  const text = wanted.trim().toLowerCase();
  if (lensIdSchema.safeParse(text).success) {
    const byId = lenses.find((lens) => lens.id === text);
    if (byId !== undefined) return byId;
    throw new Error(`This phone has no lens ${text}. Use camera_lenses to see the lenses.`);
  }
  const current = options.currentLens === undefined ? undefined : lenses.find((lens) => lens.id === options.currentLens);
  const facing: CameraFacing = text === "front" ? "front" : text === "back" ? "back" : (options.facing ?? (current === undefined ? "back" : sideFacing(current)));
  const onSide = lenses.filter((lens) => sideFacing(lens) === facing);
  if (text === "auto" || text === "front" || text === "back") {
    const main = onSide.find((lens) => lens.automatic) ?? onSide[0];
    if (main === undefined) throw new Error(`This phone has no ${facing} camera.`);
    return main;
  }
  const factor = Number(text.replace(/x$/, ""));
  if (!Number.isFinite(factor)) throw new Error(`Unknown lens ${wanted}. Use a lens id, auto, front, back, or a zoom such as 1x or 5x.`);
  const match = onSide.find((lens) => Math.abs(lensFactor(lens, lenses) - factor) < 0.05);
  if (match === undefined) {
    const available = onSide.map((lens) => `${lensFactor(lens, lenses)}x`).join(", ");
    throw new Error(`This phone has no ${factor}x lens on the ${facing} camera. Available: ${available || "none"}.`);
  }
  return match;
}

export function friendlyToProChange(
  input: FriendlyCameraSettings,
  context: { readonly lenses: readonly Lens[]; readonly currentLens?: string | undefined; readonly facing?: CameraFacing | undefined },
): ProChange {
  const change: Record<string, unknown> = {};
  if (input.lens !== undefined) {
    change["lens"] = resolveLensInput(input.lens, context.lenses, {
      ...(context.currentLens === undefined ? {} : { currentLens: context.currentLens }),
      ...(context.facing === undefined ? {} : { facing: context.facing }),
    }).id;
  }
  if (input.zoom !== undefined) change["zoom"] = input.zoom;
  if (input.iso !== undefined) change["iso"] = input.iso;
  if (input.shutter !== undefined) change["shutterNs"] = parseShutterNs(input.shutter);
  if (input.ev !== undefined) change["ev"] = input.ev;
  if (input.focus !== undefined) change["focus"] = parseFocus(input.focus);
  if (input.white_balance !== undefined) change["whiteBalance"] = parseWhiteBalance(input.white_balance);
  if (input.torch !== undefined) change["torch"] = parseTorch(input.torch);
  if (input.stabilization !== undefined) change["stabilization"] = input.stabilization;
  if (input.size !== undefined) {
    const size = parseSize(input.size);
    if (size === undefined) throw new Error('The size must look like "1920x1080".');
    change["width"] = size.width;
    change["height"] = size.height;
  }
  if (input.fps !== undefined) change["fps"] = Math.min(240, Math.max(1, Math.round(input.fps)));
  if (input.bitrate !== undefined) {
    const bits = parseBitrate(input.bitrate);
    if (bits === undefined) throw new Error("The bitrate must be between 0.5 and 200 Mbps.");
    change["bitRate"] = bits;
  }
  if (input.locks !== undefined) Object.assign(change, parseLocks(input.locks));
  if (input.noise_reduction !== undefined) change["noiseReduction"] = input.noise_reduction;
  if (input.sharpening !== undefined) change["sharpening"] = input.sharpening;
  return proChangeSchema.parse(change);
}

function trimNumber(value: number, digits = 1): string {
  const rounded = Number(value.toFixed(digits));
  return String(rounded);
}

export function lensName(lens: Lens, lenses: readonly Lens[]): string {
  const factor = lensFactor(lens, lenses);
  const kind = factor < 0.9 ? "ultrawide" : factor > 1.2 ? "tele" : "main";
  return `${trimNumber(factor)}x ${kind}`;
}

export function lensCameraLabel(lens: Lens, lenses: readonly Lens[]): string {
  return `${lensName(lens, lenses)} (${lens.facing})`;
}

export type AgentLens = Lens & { readonly closest_focus_m: number | null };

/** The nearest focus in metres for agents, or null when the lens doesn't say. */
export function closestFocusMetres(lens: Lens): number | null {
  return lens.nearestFocus > 0 ? Number((1 / lens.nearestFocus).toFixed(2)) : null;
}

/** The lens as agents see it in camera_lenses: all lens data plus nearest focus in metres. */
export function agentLens(lens: Lens): AgentLens {
  return { ...lens, closest_focus_m: closestFocusMetres(lens) };
}

export function describeLens(lens: Lens, lenses: readonly Lens[]): string {
  const parts = [`${lensName(lens, lenses)} (${lens.id}, ${lens.facing})`];
  if (lens.automatic) parts.push("auto: the phone picks the lens");
  if (lens.equivalentMm > 0) parts.push(`${Math.round(lens.equivalentMm)} mm`);
  if (lens.aperture > 0) parts.push(`f/${trimNumber(lens.aperture, 2)}`);
  parts.push(`zoom ${trimNumber(lens.zoom[0])}x to ${trimNumber(lens.zoom[1])}x`);
  if (lens.iso !== undefined) parts.push(`ISO ${Math.round(lens.iso[0])} to ${Math.round(lens.iso[1])}`);
  if (lens.shutterNs !== undefined) parts.push(`${shutterText(lens.shutterNs[0])} to ${shutterText(lens.shutterNs[1])}`);
  else parts.push("no manual exposure");
  if (lens.ev !== undefined) parts.push(`EV ${trimNumber(lens.ev.min)} to ${trimNumber(lens.ev.max)}`);
  const closest = closestFocusMetres(lens);
  parts.push(
    closest === null
      ? "fixed focus"
      : `focus to ${trimNumber(1 / lens.nearestFocus, 2)} m (closest_focus_m ${closest})`,
  );
  if (lens.focusPoint) parts.push("focus point");
  if (lens.torchLevels > 0) parts.push(lens.torchLevels === 1 ? "torch" : `torch ${lens.torchLevels} levels`);
  if (lens.kelvin) parts.push("kelvin");
  if (lens.raw) parts.push("RAW");
  const video = lens.video[0];
  if (video !== undefined) parts.push(`video up to ${video.width}x${video.height} ${trimNumber(video.maxFps)} fps`);
  const photo = lens.photo[0];
  if (photo !== undefined) parts.push(`photo up to ${photo.width}x${photo.height}`);
  return parts.join(", ");
}

export function describeProSettings(settings: ProSettings, lenses: readonly Lens[], measured?: Measured): string[] {
  const lens = lenses.find((item) => item.id === settings.lens);
  const lensText = lens === undefined ? `lens ${settings.lens}` : `${lensName(lens, lenses)} (${lens.id}, ${lens.facing})`;
  const focus =
    settings.focus === "auto"
      ? "auto"
      : typeof settings.focus === "number"
        ? `${trimNumber(settings.focus === 0 ? 0 : 1 / settings.focus, 2)} m`
        : `point (${trimNumber(settings.focus.x, 2)}, ${trimNumber(settings.focus.y, 2)})`;
  const whiteBalance = typeof settings.whiteBalance === "number" ? `${settings.whiteBalance} K` : settings.whiteBalance;
  const torch = settings.torch === 0 ? "off" : settings.torch === 1 ? "on" : `level ${settings.torch}`;
  const lines = [
    `Lens: ${lensText}.`,
    `Settings: ISO ${settings.iso === "auto" ? "auto" : settings.iso}, shutter ${settings.shutterNs === "auto" ? "auto" : shutterText(settings.shutterNs)}, EV ${settings.ev >= 0 ? "+" : ""}${trimNumber(settings.ev, 2)}, focus ${focus}, white balance ${whiteBalance}, zoom ${trimNumber(settings.zoom, 2)}x, ${settings.width}x${settings.height} ${settings.fps} fps, ${trimNumber(settings.bitRate / 1_000_000, 1)} Mbps, torch ${torch}, stabilization ${settings.stabilization}, noise reduction ${settings.noiseReduction}, sharpening ${settings.sharpening}${settings.lockExposure ? ", exposure locked" : ""}${settings.lockWhiteBalance ? ", white balance locked" : ""}.`,
  ];
  if (measured !== undefined) {
    const measuredLens = lenses.find((item) => item.id === measured.lens);
    lines.push(
      `Measured: ${measuredLens === undefined ? `lens ${measured.lens}` : lensName(measuredLens, lenses)}, ISO ${Math.round(measured.iso)}, shutter ${measured.shutterNs > 0 ? shutterText(measured.shutterNs) : "unknown"}, f/${trimNumber(measured.aperture, 2)}, focus ${measured.focus > 0 ? `${trimNumber(1 / measured.focus, 2)} m` : "infinity"}, zoom ${trimNumber(measured.zoom, 2)}x, focus state ${measured.focusState}.`,
    );
  }
  return lines;
}

export function lensFacing(lenses: readonly Lens[], lensId: string, fallback: CameraFacing = "back"): CameraFacing {
  const lens = lenses.find((item) => item.id === lensId);
  return lens === undefined ? fallback : sideFacing(lens);
}

export function capabilityForFacing(facing: CameraFacing): "front_camera" | "back_camera" {
  return facing === "front" ? "front_camera" : "back_camera";
}

export function defaultLensForFacing(lenses: readonly Lens[], facing: CameraFacing): Lens | undefined {
  const onSide = lenses.filter((lens) => sideFacing(lens) === facing);
  return onSide.find((lens) => lens.automatic) ?? onSide[0];
}
