/** A small luminance histogram drawn from the picture on screen. */

export const HISTOGRAM_INTERVAL_MS = 100;
export const HISTOGRAM_BINS = 32;

/** Counts luminance into bins and scales the tallest bin to 1. */
export function histogramFromPixels(data: Uint8ClampedArray, bins = HISTOGRAM_BINS): readonly number[] {
  const count = Math.max(1, Math.floor(bins));
  const values = Array.from({ length: count }, () => 0);
  for (let index = 0; index + 3 < data.length; index += 4) {
    const alpha = data[index + 3] ?? 255;
    if (alpha < 8) continue;
    const red = data[index] ?? 0;
    const green = data[index + 1] ?? 0;
    const blue = data[index + 2] ?? 0;
    const luminance = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    const bin = Math.min(count - 1, Math.max(0, Math.floor((luminance / 256) * count)));
    values[bin] = (values[bin] ?? 0) + 1;
  }
  let peak = 0;
  for (const value of values) peak = Math.max(peak, value);
  if (peak === 0) return Array.from({ length: count }, () => 0);
  return values.map((value) => value / peak);
}

/** Draws normalized bins as filled bars with the element's current text colour. */
export function drawHistogram(canvas: HTMLCanvasElement, bins: readonly number[], color: string): void {
  const context = canvas.getContext("2d");
  if (context === null || context === undefined) return;
  const width = canvas.width;
  const height = canvas.height;
  if (width <= 0 || height <= 0) return;
  context.clearRect(0, 0, width, height);
  if (bins.length === 0) return;
  context.fillStyle = color;
  const barWidth = width / bins.length;
  for (let index = 0; index < bins.length; index += 1) {
    const value = Math.min(1, Math.max(0, bins[index] ?? 0));
    const barHeight = Math.round(value * height);
    if (barHeight <= 0) continue;
    context.fillRect(index * barWidth, height - barHeight, Math.max(1, barWidth - 0.5), barHeight);
  }
}

export interface HistogramPoller {
  stop(): void;
}

/** Reads the picture at most ten times a second until stopped. */
export function createHistogramPoller(
  read: () => Uint8ClampedArray | undefined,
  onBins: (bins: readonly number[]) => void,
  intervalMs = HISTOGRAM_INTERVAL_MS,
): HistogramPoller {
  const timer = setInterval(() => {
    const data = read();
    if (data === undefined) return;
    onBins(histogramFromPixels(data));
  }, intervalMs);
  return {
    stop: () => clearInterval(timer),
  };
}
