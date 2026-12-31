import { afterEach, describe, expect, it, vi } from "vitest";
import { photoRequestSchema } from "../../../shared/pro-camera.js";
import { makeLens } from "./fixtures";
import {
  DEFAULT_PHOTO_OPTIONS,
  PREVIEW_VISIBLE_MS,
  effectivePhotoFormat,
  formatBurst,
  formatElapsed,
  photoFormatsFor,
  photoRequestFor,
  startCountdown,
} from "./photo";

afterEach(() => {
  vi.useRealTimers();
});

describe("photo requests", () => {
  it("builds a single JPEG by default", () => {
    expect(photoRequestFor(DEFAULT_PHOTO_OPTIONS)).toEqual({
      format: "jpeg",
      quality: 95,
      count: 1,
      flash: false,
    });
    expect(photoRequestSchema.safeParse(photoRequestFor(DEFAULT_PHOTO_OPTIONS)).success).toBe(true);
  });

  it("uses the chosen burst and never sends bracket together with a burst", () => {
    const burst = photoRequestFor({ ...DEFAULT_PHOTO_OPTIONS, burst: 4 });
    expect(burst.count).toBe(4);
    expect(burst.bracket).toBeUndefined();
    const bracket = photoRequestFor({ ...DEFAULT_PHOTO_OPTIONS, burst: 4, bracket: true });
    expect(bracket.count).toBe(1);
    expect(bracket.bracket).toEqual([-2, 0, 2]);
    expect(photoRequestSchema.safeParse(bracket).success).toBe(true);
  });

  it("clamps the burst to the allowed range", () => {
    expect(photoRequestFor({ ...DEFAULT_PHOTO_OPTIONS, burst: 99 }).count).toBe(10);
    expect(photoRequestFor({ ...DEFAULT_PHOTO_OPTIONS, burst: 0 }).count).toBe(1);
    expect(formatBurst(1)).toBe("1 photo");
    expect(formatBurst(3)).toBe("3 photos");
  });

  it("only offers RAW formats when the lens can write them", () => {
    const rawLens = makeLens({ raw: true });
    const jpegLens = makeLens({ raw: false });
    expect(photoFormatsFor(rawLens).map((option) => option.value)).toEqual(["jpeg", "raw", "both"]);
    expect(photoFormatsFor(jpegLens).map((option) => option.value)).toEqual(["jpeg"]);
    expect(effectivePhotoFormat("raw", jpegLens)).toBe("jpeg");
    expect(effectivePhotoFormat("both", rawLens)).toBe("both");
    expect(photoRequestFor({ ...DEFAULT_PHOTO_OPTIONS, format: "both" }, jpegLens).format).toBe("jpeg");
    expect(photoRequestFor({ ...DEFAULT_PHOTO_OPTIONS, format: "raw" }, rawLens).format).toBe("raw");
  });

  it("keeps the preview up for a few seconds", () => {
    expect(PREVIEW_VISIBLE_MS).toBe(5_000);
  });
});

describe("self timer countdown", () => {
  it("counts in the window and fires once at zero", () => {
    vi.useFakeTimers();
    const ticks: number[] = [];
    let done = 0;
    const cancel = startCountdown(
      3,
      (remaining) => ticks.push(remaining),
      () => {
        done += 1;
      },
    );
    expect(ticks).toEqual([3]);
    vi.advanceTimersByTime(1_000);
    expect(ticks).toEqual([3, 2]);
    vi.advanceTimersByTime(1_000);
    expect(ticks).toEqual([3, 2, 1]);
    vi.advanceTimersByTime(1_000);
    expect(done).toBe(1);
    vi.advanceTimersByTime(5_000);
    expect(done).toBe(1);
    cancel();
  });

  it("stops without a photo when cancelled", () => {
    vi.useFakeTimers();
    const ticks: number[] = [];
    let done = 0;
    const cancel = startCountdown(
      10,
      (remaining) => ticks.push(remaining),
      () => {
        done += 1;
      },
    );
    vi.advanceTimersByTime(2_000);
    cancel();
    vi.advanceTimersByTime(20_000);
    expect(done).toBe(0);
    expect(ticks).toEqual([10, 9, 8]);
  });
});

describe("recording time", () => {
  it("shows minutes and seconds, and hours when long", () => {
    expect(formatElapsed(0)).toBe("00:00");
    expect(formatElapsed(12_400)).toBe("00:12");
    expect(formatElapsed(62_000)).toBe("01:02");
    expect(formatElapsed(-5_000)).toBe("00:00");
    expect(formatElapsed(3_723_000)).toBe("1:02:03");
  });
});
