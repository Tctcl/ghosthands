import { MAIN_DISPLAY, screenKey } from "../../shared/screen.js";

/** Canvases that have drawn at least one frame, by device serial and display. Agents' screenshots come from here. */
const canvases = new Map<string, HTMLCanvasElement>();

export function markDrawn(serial: string, canvas: HTMLCanvasElement, display: string = MAIN_DISPLAY): void {
  canvases.set(screenKey(serial, display), canvas);
}

export function forget(serial: string, canvas: HTMLCanvasElement | null, display: string = MAIN_DISPLAY): void {
  const key = screenKey(serial, display);
  if (canvases.get(key) === canvas) canvases.delete(key);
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
  context.drawImage(canvas, 0, 0, width, height);
  const blob = await target.convertToBlob({ type: "image/jpeg", quality: 0.8 });
  return new Uint8Array(await blob.arrayBuffer());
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
