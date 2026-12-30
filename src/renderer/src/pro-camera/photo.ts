import { photoRequestSchema, type Lens, type PhotoRequest } from "../../../shared/pro-camera.js";

export type PhotoFormat = "jpeg" | "raw" | "both";
export type SelfTimerSeconds = 0 | 3 | 10;

export const PHOTO_QUALITY = 95;
export const PREVIEW_VISIBLE_MS = 5_000;
export const BRACKET_EXPOSURES = [-2, 0, 2] as const;

export interface PhotoOptions {
  readonly format: PhotoFormat;
  readonly burst: number;
  readonly bracket: boolean;
  readonly selfTimer: SelfTimerSeconds;
}

export const DEFAULT_PHOTO_OPTIONS: PhotoOptions = {
  format: "jpeg",
  burst: 1,
  bracket: false,
  selfTimer: 0,
};

export const PHOTO_FORMAT_OPTIONS: readonly { readonly value: PhotoFormat; readonly label: string }[] = [
  { value: "jpeg", label: "JPEG" },
  { value: "raw", label: "RAW" },
  { value: "both", label: "JPEG and RAW" },
];

export const SELF_TIMER_OPTIONS: readonly { readonly value: SelfTimerSeconds; readonly label: string }[] = [
  { value: 0, label: "Off" },
  { value: 3, label: "3 s" },
  { value: 10, label: "10 s" },
];

export const BURST_MIN = 1;
export const BURST_MAX = 10;

/** Only offers formats the lens can write. */
export function photoFormatsFor(lens: Lens): readonly { readonly value: PhotoFormat; readonly label: string }[] {
  return lens.raw ? PHOTO_FORMAT_OPTIONS : PHOTO_FORMAT_OPTIONS.filter((option) => option.value === "jpeg");
}

export function effectivePhotoFormat(format: PhotoFormat, lens: Lens | undefined): PhotoFormat {
  if (lens !== undefined && !lens.raw && format !== "jpeg") return "jpeg";
  return format;
}

export function clampBurst(count: number): number {
  if (!Number.isFinite(count)) return 1;
  return Math.min(BURST_MAX, Math.max(BURST_MIN, Math.round(count)));
}

/** Turns the panel choices into a valid request. Bracket snaps replace a burst. */
export function photoRequestFor(options: PhotoOptions, lens?: Lens): PhotoRequest {
  const format = effectivePhotoFormat(options.format, lens);
  if (options.bracket) {
    return photoRequestSchema.parse({
      format,
      quality: PHOTO_QUALITY,
      count: 1,
      bracket: [...BRACKET_EXPOSURES],
      flash: false,
    });
  }
  return photoRequestSchema.parse({
    format,
    quality: PHOTO_QUALITY,
    count: clampBurst(options.burst),
    flash: false,
  });
}

/** Counts down in the window and calls onDone once at zero. Returns a cancel function. */
export function startCountdown(
  seconds: number,
  onTick: (remaining: number) => void,
  onDone: () => void,
): () => void {
  let remaining = Math.max(0, Math.ceil(seconds));
  onTick(remaining);
  if (remaining === 0) {
    onDone();
    return () => undefined;
  }
  let finished = false;
  const timer = setInterval(() => {
    if (finished) return;
    remaining -= 1;
    if (remaining <= 0) {
      finished = true;
      clearInterval(timer);
      onDone();
      return;
    }
    onTick(remaining);
  }, 1_000);
  return () => {
    if (finished) return;
    finished = true;
    clearInterval(timer);
  };
}

/** "00:12", or "1:02:03" after an hour. */
export function formatElapsed(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1_000));
  const hours = Math.floor(seconds / 3_600);
  const minutes = Math.floor((seconds % 3_600) / 60);
  const rest = seconds % 60;
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
  return `${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
}

export function formatBurst(count: number): string {
  return count === 1 ? "1 photo" : `${count} photos`;
}
