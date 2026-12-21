/**
 * Coordinate spaces:
 * - device: the phone's physical pixels (what uiautomator reports),
 * - video: the scrcpy stream's pixels (what control messages use),
 * - shot: the screenshot an agent sees (video scaled so its longest side fits a limit).
 * Agents only ever see shot coordinates.
 */

export interface Size {
  readonly width: number;
  readonly height: number;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** The screenshot size for a video, scaled down (never up) so its longest side is at most maxSide. */
export function shotSize(video: Size, maxSide: number): Size {
  const scale = Math.min(1, maxSide / Math.max(video.width, video.height));
  return { width: Math.max(1, Math.round(video.width * scale)), height: Math.max(1, Math.round(video.height * scale)) };
}

function clamp(value: number, max: number): number {
  return Math.min(Math.max(Math.round(value), 0), max - 1);
}

/** Maps a point from one space to another, clamped inside the target. */
export function mapPoint(point: Point, from: Size, to: Size): Point {
  return { x: clamp((point.x / from.width) * to.width, to.width), y: clamp((point.y / from.height) * to.height, to.height) };
}

/** True when the point lies inside the size. */
export function inside(point: Point, size: Size): boolean {
  return point.x >= 0 && point.y >= 0 && point.x < size.width && point.y < size.height;
}
