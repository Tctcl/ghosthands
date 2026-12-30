import type { CameraFacing } from "../../../shared/camera.js";
import {
  lensFactor,
  shutterText,
  type Lens,
  type Measured,
  type ProChange,
  type ProSettings,
} from "../../../shared/pro-camera.js";

/** Every third of a stop from ISO 50 to ISO 12,800, the highest the phone offers including brightening. */
export const ISO_STOPS: readonly number[] = [
  50, 64, 80, 100, 125, 160, 200, 250, 320, 400, 500, 640, 800, 1000, 1250, 1600, 2000, 2500, 3200, 4000,
  5000, 6400, 8000, 10000, 12800,
];

const SHUTTER_SECONDS: readonly number[] = [
  1 / 8000, 1 / 6400, 1 / 5000, 1 / 4000, 1 / 3200, 1 / 2500, 1 / 2000, 1 / 1600, 1 / 1250, 1 / 1000,
  1 / 800, 1 / 640, 1 / 500, 1 / 400, 1 / 320, 1 / 250, 1 / 200, 1 / 160, 1 / 125, 1 / 100, 1 / 80, 1 / 60,
  1 / 50, 1 / 40, 1 / 30, 1 / 25, 1 / 20, 1 / 16, 1 / 13, 1 / 10, 1 / 8, 1 / 6, 1 / 5, 1 / 4, 1 / 3,
  0.4, 0.5, 0.6, 0.8, 1, 1.3, 1.6, 2, 2.5, 3.2, 4, 5, 6, 8, 10, 13, 15, 20, 25, 30, 40, 50, 60,
];

/** Shutter speeds from 1/8000 s to 60 s in stops. */
export const SHUTTER_STOPS_NS: readonly number[] = SHUTTER_SECONDS.map((seconds) => Math.round(seconds * 1_000_000_000));

export function clampNumber(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

function sortedUnique(values: readonly number[]): readonly number[] {
  return [...new Set(values)].toSorted((left, right) => left - right);
}

function withIncluded(values: readonly number[], include: number | undefined, low: number, high: number): readonly number[] {
  if (include === undefined || !Number.isFinite(include)) return values;
  const limited = clampNumber(include, low, high);
  if (values.includes(limited)) return values;
  return sortedUnique([...values, limited]);
}

/** ISO values of the lens in stops, plus the measured or current value when it sits between stops. */
export function isoStops(lens: Lens, include?: number): readonly number[] {
  if (lens.iso === undefined) return [];
  const [low, high] = lens.iso;
  const stops = ISO_STOPS.filter((value) => value >= low && value <= high);
  const base = stops.length === 0 ? sortedUnique([low, high]) : stops;
  return withIncluded(base, include, low, high);
}

/** Shutter speeds of the lens in stops, plus the measured or current value when it sits between stops. */
export function shutterStops(lens: Lens, include?: number): readonly number[] {
  if (lens.shutterNs === undefined) return [];
  const [low, high] = lens.shutterNs;
  const stops = SHUTTER_STOPS_NS.filter((value) => value >= low && value <= high);
  const base = stops.length === 0 ? sortedUnique([low, high]) : stops;
  return withIncluded(base, include, low, high);
}

/**
 * Focus distances in dioptres in stops: infinity (0), then doubling dioptres up to the nearest focus.
 * Each stop halves the focus distance.
 */
export function focusStops(nearestFocus: number, include?: number): readonly number[] {
  if (!Number.isFinite(nearestFocus) || nearestFocus <= 0) return [];
  const values: number[] = [0];
  for (let halving = 7; halving >= 1; halving -= 1) {
    values.push(Number((nearestFocus / 2 ** halving).toFixed(4)));
  }
  values.push(nearestFocus);
  const base = sortedUnique(values);
  if (include === undefined || !Number.isFinite(include)) return base;
  const limited = clampNumber(include, 0, nearestFocus);
  if (base.includes(limited)) return base;
  return sortedUnique([...base, limited]);
}

/** Index of the stop closest to a value. */
export function nearestStopIndex(stops: readonly number[], value: number): number {
  if (stops.length === 0) return 0;
  let best = 0;
  let distance = Number.POSITIVE_INFINITY;
  for (let index = 0; index < stops.length; index += 1) {
    const candidate = stops[index];
    if (candidate === undefined) continue;
    const next = Math.abs(Math.log(Math.max(candidate, 0.000001)) - Math.log(Math.max(value, 0.000001)));
    if (next < distance) {
      distance = next;
      best = index;
    }
  }
  return best;
}

export function stopAtIndex(stops: readonly number[], index: number): number | undefined {
  if (stops.length === 0) return undefined;
  return stops[clampNumber(Math.round(index), 0, stops.length - 1)];
}

export function lensButtonLabel(lens: Lens, lenses: readonly Lens[]): string {
  return lens.automatic ? "Auto" : `${lensFactor(lens, lenses)}x`;
}

export function lensButtonTitle(lens: Lens, lenses: readonly Lens[]): string {
  const label = lensButtonLabel(lens, lenses);
  return lens.nearestFocus > 0 ? `${label}, sharp from ${formatFocusDistance(lens.nearestFocus)}` : label;
}

export function visibleLenses(lenses: readonly Lens[], facing: CameraFacing): readonly Lens[] {
  const matching = lenses.filter((lens) => lens.facing === facing);
  return matching.length > 0 ? matching : lenses;
}

export function automaticLens(lenses: readonly Lens[], facing: CameraFacing): Lens | undefined {
  const side = visibleLenses(lenses, facing);
  return side.find((lens) => lens.automatic) ?? side.find((lens) => lens.facing === facing) ?? side[0];
}

/** The lens whose limits apply to settings. */
export function currentLens(lenses: readonly Lens[], settings: ProSettings, facing: CameraFacing): Lens | undefined {
  const side = visibleLenses(lenses, facing);
  return side.find((lens) => lens.id === settings.lens) ?? side[0] ?? lenses[0];
}

export function formatFocusDistance(dioptres: number): string {
  if (!Number.isFinite(dioptres) || dioptres <= 0) return "Infinity";
  const metres = 1 / dioptres;
  if (metres >= 10) return `${Math.round(metres)} m`;
  if (metres >= 1) return `${Number(metres.toFixed(1))} m`;
  return `${Math.round(metres * 100)} cm`;
}

export function isoValueText(value: ProSettings["iso"], measured: Measured | undefined): string {
  if (value === "auto") return measured === undefined ? "Auto" : `Auto (${measured.iso})`;
  return String(value);
}

export function shutterValueText(value: ProSettings["shutterNs"], measured: Measured | undefined): string {
  if (value === "auto") return measured === undefined ? "Auto" : `Auto (${shutterText(measured.shutterNs)})`;
  return shutterText(value);
}

export function focusValueText(value: ProSettings["focus"], measured: Measured | undefined): string {
  if (value === "auto") {
    return measured === undefined ? "Auto" : `Auto (${formatFocusDistance(measured.focus)})`;
  }
  if (typeof value === "number") return formatFocusDistance(value);
  return "Point";
}

export function formatEv(value: number): string {
  if (Math.abs(value) < 0.05) return "0 EV";
  return `${value > 0 ? "+" : ""}${Number(value.toFixed(1))} EV`;
}

export function formatZoom(value: number): string {
  return `${Number(value.toFixed(1))}x`;
}

export function formatBitrateValue(bitsPerSecond: number): string {
  const mbps = bitsPerSecond / 1_000_000;
  if (mbps >= 1) return `${Number(mbps.toFixed(1))} Mb/s`;
  return `${Math.round(bitsPerSecond / 1000)} kb/s`;
}

export function formatResolution(width: number, height: number): string {
  return `${width} × ${height}`;
}

const STANDARD_FPS = [15, 24, 25, 30, 48, 60, 90, 120, 240] as const;
const BITRATE_MBPS = [2, 4, 8, 12, 16, 24, 32, 48, 64, 100, 150, 200] as const;

/** Frame rates a video size offers, always including the current value when it fits. */
export function frameRatesFor(maxFps: number, current: number): readonly number[] {
  const limit = Math.max(1, Math.floor(maxFps));
  const options: number[] = STANDARD_FPS.filter((fps) => fps <= limit);
  if (options.length === 0) options.push(limit);
  if (current >= 1 && current <= limit && !options.includes(current)) options.push(current);
  return [...new Set(options)].toSorted((left, right) => left - right);
}

/** Bitrates in bits per second, always including the current value. */
export function bitrateOptions(current: number): readonly number[] {
  const options = BITRATE_MBPS.map((mbps) => mbps * 1_000_000);
  if (current >= 500_000 && !options.includes(current)) options.push(current);
  return options.toSorted((left, right) => left - right);
}

export function whiteBalanceLabel(value: ProSettings["whiteBalance"]): string {
  if (typeof value === "number") return `${value} K`;
  switch (value) {
    case "auto":
      return "Auto";
    case "incandescent":
      return "Incandescent";
    case "fluorescent":
      return "Fluorescent";
    case "warm-fluorescent":
      return "Warm fluorescent";
    case "daylight":
      return "Daylight";
    case "cloudy":
      return "Cloudy";
    case "twilight":
      return "Twilight";
    case "shade":
      return "Shade";
  }
}

export function stabilizationLabel(value: ProSettings["stabilization"]): string {
  switch (value) {
    case "off":
      return "Off";
    case "optical":
      return "Optical";
    case "video":
      return "Video";
    case "strong":
      return "Strong";
  }
}

export function processingLabel(value: ProSettings["noiseReduction"]): string {
  switch (value) {
    case "off":
      return "Off";
    case "fast":
      return "Fast";
    case "high":
      return "High";
  }
}

/** Exposure correction only has an effect while ISO or shutter follows the scene. */
export function canUseEv(settings: ProSettings, lens: Lens): boolean {
  return lens.ev !== undefined && (settings.iso === "auto" || settings.shutterNs === "auto");
}

/** Double click returns exposure, focus and colour to automatic. */
export function autoResetChange(): ProChange {
  return {
    iso: "auto",
    shutterNs: "auto",
    ev: 0,
    focus: "auto",
    whiteBalance: "auto",
    lockExposure: false,
    lockWhiteBalance: false,
  };
}

/** One smooth zoom step for a wheel turn, limited to the lens. */
export function zoomForWheel(current: number, deltaY: number, range: readonly [number, number]): number {
  const next = clampNumber(current * Math.exp(-deltaY * 0.0015), range[0], range[1]);
  return Number(next.toFixed(3));
}

export type FocusOutcome = "searching" | "focused" | "failed";

export function focusOutcome(state: Measured["focusState"] | undefined): FocusOutcome {
  if (state === "focused") return "focused";
  if (state === "failed") return "failed";
  return "searching";
}

/** Until a new measurement arrives after a click, the focus frame shows that it is still searching. */
export function focusOutcomeAfterClick(
  current: Measured | undefined,
  measuredAtClick: Measured | undefined,
): FocusOutcome {
  if (measuredAtClick === undefined && current === undefined) return "searching";
  if (measuredAtClick !== undefined && current === measuredAtClick) return "searching";
  return focusOutcome(current?.focusState);
}

export function focusOutcomeLabel(outcome: FocusOutcome): string {
  switch (outcome) {
    case "focused":
      return "Sharp";
    case "failed":
      return "Not sharp";
    case "searching":
      return "Focusing";
  }
}

/** How long the focus frame stays after it became sharp or failed, or while still searching. */
export function focusFrameDuration(outcome: FocusOutcome): number {
  return outcome === "searching" ? 4_000 : 1_200;
}
