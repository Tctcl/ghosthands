import { afterEach, describe, expect, it, vi } from "vitest";
import { HISTOGRAM_BINS, HISTOGRAM_INTERVAL_MS, createHistogramPoller, histogramFromPixels } from "./histogram";

afterEach(() => {
  vi.useRealTimers();
});

function pixels(values: readonly { r: number; g: number; b: number; a?: number }[]): Uint8ClampedArray {
  const data = new Uint8ClampedArray(values.length * 4);
  values.forEach((value, index) => {
    data[index * 4] = value.r;
    data[index * 4 + 1] = value.g;
    data[index * 4 + 2] = value.b;
    data[index * 4 + 3] = value.a ?? 255;
  });
  return data;
}

describe("histogram", () => {
  it("counts dark and bright pixels and scales the tallest bin to one", () => {
    const data = pixels([
      { r: 0, g: 0, b: 0 },
      { r: 0, g: 0, b: 0 },
      { r: 255, g: 255, b: 255 },
      { r: 255, g: 255, b: 255, a: 0 },
    ]);
    const bins = histogramFromPixels(data);
    expect(bins).toHaveLength(HISTOGRAM_BINS);
    expect(bins[0]).toBe(1);
    expect(bins[bins.length - 1]).toBe(0.5);
    expect(bins.reduce((sum, value) => sum + value, 0)).toBeGreaterThan(0);
  });

  it("returns empty bins for an empty picture", () => {
    expect(histogramFromPixels(new Uint8ClampedArray(0))).toEqual(Array.from({ length: HISTOGRAM_BINS }, () => 0));
  });

  it("reads at most ten times a second until stopped", () => {
    vi.useFakeTimers();
    let reads = 0;
    const deliveries: (readonly number[])[] = [];
    const poller = createHistogramPoller(
      () => {
        reads += 1;
        return pixels([{ r: 128, g: 128, b: 128 }]);
      },
      (bins) => {
        deliveries.push(bins);
      },
    );
    expect(HISTOGRAM_INTERVAL_MS).toBe(100);
    vi.advanceTimersByTime(950);
    expect(reads).toBe(9);
    vi.advanceTimersByTime(50);
    expect(reads).toBe(10);
    expect(deliveries).toHaveLength(10);
    poller.stop();
    vi.advanceTimersByTime(1_000);
    expect(reads).toBe(10);
  });

  it("skips frames when there is no picture yet", () => {
    vi.useFakeTimers();
    let delivered = 0;
    const poller = createHistogramPoller(
      () => undefined,
      () => {
        delivered += 1;
      },
    );
    vi.advanceTimersByTime(1_000);
    expect(delivered).toBe(0);
    poller.stop();
  });
});
