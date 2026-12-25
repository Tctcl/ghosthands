import type { Size } from "../shared/geometry.js";

/** Parses `adb shell wm size`: prefers an override size over the physical one. */
export function parseScreenSize(output: string): Size | undefined {
  let physical: Size | undefined;
  let override: Size | undefined;
  for (const line of output.split(/\r?\n/)) {
    const match = /^\s*(Physical|Override) size:\s*(\d+)x(\d+)\s*$/.exec(line);
    if (match === null) continue;
    const width = Number(match[2]);
    const height = Number(match[3]);
    if (width <= 0 || height <= 0) continue;
    const size = { width, height };
    if (match[1] === "Override") override = size;
    else physical = size;
  }
  return override ?? physical;
}

/**
 * Parses the current display rotation (0..3) from `adb shell dumpsys input`. Newer Android versions
 * no longer print SurfaceOrientation, but still list the built-in screen's viewport.
 */
export function parseRotation(output: string): 0 | 1 | 2 | 3 | undefined {
  for (const line of output.split(/\r?\n/)) {
    const match =
      /^\s*SurfaceOrientation:\s*(\d+)\s*$/.exec(line) ?? /^\s*Viewport INTERNAL: displayId=0,.*?\borientation=(\d+),/.exec(line);
    if (match === null) continue;
    const rotation = Number(match[1]);
    if (rotation === 0 || rotation === 1 || rotation === 2 || rotation === 3) return rotation;
  }
  return undefined;
}

/** Swaps width and height for landscape rotations (1 and 3). */
export function rotateSize(size: Size, rotation: 0 | 1 | 2 | 3 | undefined): Size {
  return rotation === 1 || rotation === 3 ? { width: size.height, height: size.width } : size;
}

/** Resolves the current screen size from `wm size` and `dumpsys input` output. */
export function deviceSizeFrom(screenSizeOutput: string, inputOutput: string): Size | undefined {
  const size = parseScreenSize(screenSizeOutput);
  return size === undefined ? undefined : rotateSize(size, parseRotation(inputOutput));
}
