/** Geometry for the picture inside a camera preview: object-fit contain and click mapping. */

export const COMPACT_OVERLAY_WIDTH = 300;

/** Narrow camera panels keep only the most important controls. */
export function isCompactWidth(width: number): boolean {
  return width > 0 && width < COMPACT_OVERLAY_WIDTH;
}

export interface PictureSize {
  readonly width: number;
  readonly height: number;
}

export interface PictureRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface PicturePoint {
  readonly x: number;
  readonly y: number;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/** Where an object-fit: contain picture sits inside its box. */
export function containRect(box: PictureRect, frame: PictureSize): PictureRect {
  if (box.width <= 0 || box.height <= 0 || frame.width <= 0 || frame.height <= 0) {
    return { left: box.left, top: box.top, width: Math.max(0, box.width), height: Math.max(0, box.height) };
  }
  const scale = Math.min(box.width / frame.width, box.height / frame.height);
  const width = frame.width * scale;
  const height = frame.height * scale;
  return {
    left: box.left + (box.width - width) / 2,
    top: box.top + (box.height - height) / 2,
    width,
    height,
  };
}

/** Maps a point in the window to a fraction of the picture. Points in the bars around it give undefined. */
export function mapToPicture(
  box: PictureRect,
  frame: PictureSize,
  clientX: number,
  clientY: number,
): PicturePoint | undefined {
  if (box.width <= 0 || box.height <= 0 || frame.width <= 0 || frame.height <= 0) return undefined;
  const picture = containRect(box, frame);
  if (
    picture.width <= 0 ||
    picture.height <= 0 ||
    clientX < picture.left ||
    clientY < picture.top ||
    clientX > picture.left + picture.width ||
    clientY > picture.top + picture.height
  ) {
    return undefined;
  }
  return {
    x: clamp01((clientX - picture.left) / picture.width),
    y: clamp01((clientY - picture.top) / picture.height),
  };
}

/** A rectangle relative to another rectangle's top left corner. */
export function relativeRect(outer: PictureRect, inner: PictureRect): PictureRect {
  return {
    left: inner.left - outer.left,
    top: inner.top - outer.top,
    width: inner.width,
    height: inner.height,
  };
}

/** The position of a picture point in pixels inside the overlay. */
export function pointInRect(rect: PictureRect, point: PicturePoint): PicturePoint {
  return {
    x: rect.left + clamp01(point.x) * rect.width,
    y: rect.top + clamp01(point.y) * rect.height,
  };
}

export function sameRect(left: PictureRect | undefined, right: PictureRect | undefined): boolean {
  if (left === right) return true;
  if (left === undefined || right === undefined) return false;
  return (
    Math.abs(left.left - right.left) < 0.5 &&
    Math.abs(left.top - right.top) < 0.5 &&
    Math.abs(left.width - right.width) < 0.5 &&
    Math.abs(left.height - right.height) < 0.5
  );
}

/** Turns a rectangle measured inside an element that is drawn scaled into the element's own pixels. */
export function unscaledRect(rect: PictureRect, drawn: PictureSize, layout: PictureSize): PictureRect {
  const x = drawn.width > 0 && layout.width > 0 ? layout.width / drawn.width : 1;
  const y = drawn.height > 0 && layout.height > 0 ? layout.height / drawn.height : 1;
  return { left: rect.left * x, top: rect.top * y, width: rect.width * x, height: rect.height * y };
}
