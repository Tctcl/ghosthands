import { MAIN_DISPLAY, screenKey } from "../../shared/screen.js";
import { SIGNATURE_HEIGHT, SIGNATURE_LENGTH, SIGNATURE_WIDTH } from "../../shared/screen-signature.js";

/** Canvases that have drawn at least one frame, by device serial and display. Agents' screenshots come from here. */
const canvases = new Map<string, HTMLCanvasElement>();

/** How many frames each canvas has drawn, so a recording only copies new ones. */
const frames = new WeakMap<HTMLCanvasElement, number>();
export const framesDrawn = (canvas: HTMLCanvasElement): number => frames.get(canvas) ?? 0;

export function markDrawn(serial: string, canvas: HTMLCanvasElement, display: string = MAIN_DISPLAY): void {
  canvases.set(screenKey(serial, display), canvas);
  frames.set(canvas, framesDrawn(canvas) + 1);
}

export function forget(serial: string, canvas: HTMLCanvasElement | null, display: string = MAIN_DISPLAY): void {
  const key = screenKey(serial, display);
  if (canvases.get(key) === canvas) canvases.delete(key);
}

/** The canvas a screen draws on right now, for recording it. */
export function drawnCanvas(serial: string, display: string = MAIN_DISPLAY): HTMLCanvasElement | undefined {
  return canvases.get(screenKey(serial, display));
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * The current frame of a device screen (or room) as a JPEG at the given size. Waits up to
 * `waitMs` for the screen to draw its first frame, since the main process may have just opened it.
 */
export async function captureJpeg(
  serial: string,
  width: number,
  height: number,
  display: string = MAIN_DISPLAY,
  waitMs = 15_000,
  id?: string,
  area: readonly [number, number, number, number] = [0, 0, 1, 1],
): Promise<Uint8Array> {
  const deadline = Date.now() + waitMs;
  const key = screenKey(serial, display);
  let canvas = canvases.get(key);
  while (canvas === undefined && Date.now() < deadline) {
    await sleep(100);
    canvas = canvases.get(key);
  }
  if (canvas === undefined) throw new Error("The screen isn't showing in Ghosthands yet. Try again in a moment.");
  const target = new OffscreenCanvas(width, height);
  const context = target.getContext("2d");
  if (context === null) throw new Error("Could not draw the screenshot.");
  if (id !== undefined) await keepStill(id, canvas);
  const [left, top, across, down] = area;
  context.drawImage(canvas, left * canvas.width, top * canvas.height, across * canvas.width, down * canvas.height, 0, 0, width, height);
  const blob = await target.convertToBlob({ type: "image/jpeg", quality: 0.8 });
  return new Uint8Array(await blob.arrayBuffer());
}

/**
 * A small 32 x 64 grayscale signature of the current frame, for smart waits in main.
 * Waits briefly for the canvas to draw its first frame when a screen was just opened.
 */
export async function captureSignature(
  serial: string,
  display: string = MAIN_DISPLAY,
  waitMs = 2_000,
): Promise<Uint8Array> {
  const deadline = Date.now() + waitMs;
  const key = screenKey(serial, display);
  let canvas = canvases.get(key);
  while (canvas === undefined && Date.now() < deadline) {
    await sleep(100);
    canvas = canvases.get(key);
  }
  if (canvas === undefined || canvas.width === 0 || canvas.height === 0) {
    throw new Error("The screen isn't showing in Ghosthands yet. Try again in a moment.");
  }
  const target = new OffscreenCanvas(SIGNATURE_WIDTH, SIGNATURE_HEIGHT);
  const context = target.getContext("2d", { willReadFrequently: true });
  if (context === null) throw new Error("Could not read the screen.");
  // Average the pixels under each cell, so thin text is not skipped.
  context.imageSmoothingQuality = "high";
  context.drawImage(canvas, 0, 0, SIGNATURE_WIDTH, SIGNATURE_HEIGHT);
  const pixels = context.getImageData(0, 0, SIGNATURE_WIDTH, SIGNATURE_HEIGHT).data;
  const signature = new Uint8Array(SIGNATURE_LENGTH);
  for (let index = 0; index < SIGNATURE_LENGTH; index++) {
    const red = pixels[index * 4] ?? 0;
    const green = pixels[index * 4 + 1] ?? 0;
    const blue = pixels[index * 4 + 2] ?? 0;
    signature[index] = Math.round(0.299 * red + 0.587 * green + 0.114 * blue);
  }
  return signature;
}

/** The last screenshots at full size, so an agent can teach from exactly what it saw. In memory only. */
const stills = new Map<string, ImageBitmap>();
const MAX_STILLS = 3;

async function keepStill(id: string, canvas: HTMLCanvasElement): Promise<void> {
  stills.set(id, await createImageBitmap(canvas));
  for (const [old, bitmap] of stills) {
    if (stills.size <= MAX_STILLS) break;
    stills.delete(old);
    bitmap.close();
  }
}

/**
 * Boxes of the current frame at the asked sizes, as RGBA pixels one after another. Drawn into
 * one strip, so the picture is read back from the graphics card once per look.
 */
export async function captureAreas(
  serial: string,
  areas: readonly { readonly area: readonly [number, number, number, number]; readonly width: number; readonly height: number; readonly smooth?: boolean }[],
  display: string = MAIN_DISPLAY,
  still?: string,
  waitMs = 2_000,
): Promise<Uint8Array> {
  const deadline = Date.now() + waitMs;
  const key = screenKey(serial, display);
  let canvas: HTMLCanvasElement | ImageBitmap | undefined = still === undefined ? canvases.get(key) : stills.get(still);
  if (still !== undefined && canvas === undefined) throw new Error("That screenshot is too old. Take a new one and try again.");
  while (canvas === undefined && Date.now() < deadline) {
    await sleep(100);
    canvas = canvases.get(key);
  }
  if (canvas === undefined || canvas.width === 0 || canvas.height === 0) {
    throw new Error("The screen isn't showing in Ghosthands yet. Try again in a moment.");
  }
  const width = Math.max(1, ...areas.map((box) => box.width));
  const height = areas.reduce((sum, box) => sum + box.height, 0);
  const strip = new OffscreenCanvas(width, Math.max(1, height));
  const context = strip.getContext("2d", { willReadFrequently: true });
  if (context === null) throw new Error("Could not read the screen.");
  let top = 0;
  for (const { area, width: w, height: h, smooth } of areas) {
    // Adapters were taught with quick shrinking, so only those who ask get the smooth one.
    context.imageSmoothingQuality = smooth === true ? "high" : "low";
    const [x, y, across, down] = area;
    context.drawImage(canvas, x * canvas.width, y * canvas.height, across * canvas.width, down * canvas.height, 0, top, w, h);
    top += h;
  }
  const pixels = context.getImageData(0, 0, strip.width, strip.height).data;
  const result = new Uint8Array(areas.reduce((sum, box) => sum + box.width * box.height * 4, 0));
  let offset = 0;
  let row = 0;
  for (const { width: w, height: h } of areas) {
    for (let line = 0; line < h; line++) {
      const from = (row + line) * strip.width * 4;
      result.set(pixels.subarray(from, from + w * 4), offset);
      offset += w * 4;
    }
    row += h;
  }
  return result;
}

/** A full-size JPEG of the current frame, for the Use panel's Screenshot action. */
export async function captureScreenshot(
  serial: string,
  display: string = MAIN_DISPLAY,
): Promise<{ readonly data: Uint8Array; readonly width: number; readonly height: number }> {
  const canvas = canvases.get(screenKey(serial, display));
  if (canvas === undefined || canvas.width === 0 || canvas.height === 0) {
    throw new Error("The screen isn't showing in Ghosthands yet. Try again in a moment.");
  }
  const target = new OffscreenCanvas(canvas.width, canvas.height);
  const context = target.getContext("2d");
  if (context === null) throw new Error("Could not draw the screenshot.");
  context.drawImage(canvas, 0, 0);
  const blob = await target.convertToBlob({ type: "image/jpeg", quality: 0.9 });
  return {
    data: new Uint8Array(await blob.arrayBuffer()),
    width: canvas.width,
    height: canvas.height,
  };
}
