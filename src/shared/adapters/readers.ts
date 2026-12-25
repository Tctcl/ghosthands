import type { Size } from "../geometry.js";

/** Pixels cut out of the screen, 4 bytes each (RGBA). */
export interface Crop extends Size {
  readonly data: Uint8Array;
}

export const SHAPE_WIDTH = 12;
export const SHAPE_HEIGHT = 16;
export const PICTURE_SIDE = 16;
/** Boxes with text are scaled to this height, so phones and video sizes give the same shapes. */
export const TEXT_CROP_HEIGHT = 64;
/** Above this difference (0 to 1), a shape or picture is not the one we know. */
const SHAPE_LIMIT = 0.16;
const PICTURE_LIMIT = 0.13;
/** The best match must beat the best match with another label by this much. */
const CLEAR_WIN = 0.015;
/** The same digit from two places in an app differs by up to 0.09, different digits by 0.12 or more. */
const SAME_SHAPE = 0.1;

/** One letter or digit, scaled to 12 x 16 with coverage from 0 to 1, and its width by height. */
export interface Shape {
  readonly ratio: number;
  readonly cells: Float32Array;
}

export interface KnownShape {
  readonly label: string;
  readonly ratio: number;
  /** One hex digit per cell, 0 to f. */
  readonly cells: string;
}

export interface KnownPicture {
  readonly label: string;
  /** Six hex digits per cell. */
  readonly cells: string;
}

export type Ink = "light" | "dark";

interface FoundShape extends Shape {
  readonly left: number;
  /** Cut by the edge of the box, so it can't be trusted. */
  readonly cut: boolean;
  /** The two dots of a clock, such as 2:45. Known without teaching. */
  readonly colon?: true;
}

interface Dot {
  readonly x: number;
  readonly y: number;
  readonly size: number;
}

/** Pairs of equal dots above each other. Only between two letters, so specks at the side don't count. */
function findColons(dots: readonly Dot[], letters: readonly FoundShape[]): FoundShape[] {
  const colons: FoundShape[] = [];
  for (const [index, a] of dots.entries()) {
    for (const b of dots.slice(index + 1)) {
      const size = Math.max(a.size, b.size);
      const apart = Math.abs(a.y - b.y);
      if (Math.abs(a.x - b.x) > size * 0.4 || Math.abs(a.size - b.size) > size * 0.4 || apart < size * 1.5 || apart > size * 6) continue;
      const left = Math.min(a.x, b.x);
      if (letters.some((letter) => letter.left < left) && letters.some((letter) => letter.left > left)) {
        colons.push({ left, ratio: 0, cells: new Float32Array(0), cut: false, colon: true });
      }
    }
  }
  return colons;
}

/** Finds the letters in a box of text, left to right. */
export function findShapes(crop: Crop, ink: Ink = "light"): readonly FoundShape[] {
  const { width, height, data } = crop;
  const total = width * height;
  const on = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    const r = data[i * 4] ?? 0;
    const g = data[i * 4 + 1] ?? 0;
    const b = data[i * 4 + 2] ?? 0;
    on[i] = (ink === "light" ? Math.min(r, g, b) > 185 : Math.max(r, g, b) < 80) ? 1 : 0;
  }
  const seen = new Uint8Array(total);
  const found: FoundShape[] = [];
  const dots: Dot[] = [];
  for (let start = 0; start < total; start++) {
    if (on[start] !== 1 || seen[start] === 1) continue;
    seen[start] = 1;
    const pixels = [start];
    let left = width;
    let right = 0;
    let top = height;
    let bottom = 0;
    for (let next = 0; next < pixels.length; next++) {
      const p = pixels[next] ?? 0;
      const x = p % width;
      const y = (p - x) / width;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      const visit = (q: number): void => {
        if (on[q] === 1 && seen[q] === 0) {
          seen[q] = 1;
          pixels.push(q);
        }
      };
      if (x > 0) visit(p - 1);
      if (x < width - 1) visit(p + 1);
      if (y > 0) visit(p - width);
      if (y < height - 1) visit(p + width);
    }
    const w = right - left + 1;
    const h = bottom - top + 1;
    if (h >= 3 && h < height * 0.25 && w > h * 0.6 && w < h * 1.7 && pixels.length > w * h * 0.55) {
      dots.push({ x: left + w / 2, y: top + h / 2, size: h });
    }
    // Letters are upright and take up a good part of the box. Bars, lines and specks are not.
    if (h < height * 0.32 || w < h * 0.12 || w > h * 1.2 || pixels.length < w * h * 0.2) continue;
    const mask = new Set(pixels);
    const cells = new Float32Array(SHAPE_WIDTH * SHAPE_HEIGHT);
    for (let row = 0; row < SHAPE_HEIGHT; row++) {
      for (let column = 0; column < SHAPE_WIDTH; column++) {
        let covered = 0;
        for (let sample = 0; sample < 9; sample++) {
          const x = left + Math.floor(((column + ((sample % 3) + 0.5) / 3) * w) / SHAPE_WIDTH);
          const y = top + Math.floor(((row + (Math.floor(sample / 3) + 0.5) / 3) * h) / SHAPE_HEIGHT);
          if (mask.has(y * width + x)) covered++;
        }
        cells[row * SHAPE_WIDTH + column] = covered / 9;
      }
    }
    const cut = top === 0 || bottom === height - 1 || left === 0 || right === width - 1;
    found.push({ left, ratio: w / h, cells, cut });
  }
  return [...found, ...findColons(dots, found)].toSorted((a, b) => a.left - b.left);
}

export function toKnownShape(label: string, shape: Shape): KnownShape {
  return {
    label,
    ratio: Math.round(shape.ratio * 1000) / 1000,
    cells: Array.from(shape.cells, (cell) => Math.round(cell * 15).toString(16)).join(""),
  };
}

function shapeDifference(shape: Shape, known: KnownShape): number {
  let sum = 0;
  for (let i = 0; i < shape.cells.length; i++) {
    sum += Math.abs((shape.cells[i] ?? 0) - Number.parseInt(known.cells.charAt(i), 16) / 15);
  }
  return sum / shape.cells.length + Math.abs(shape.ratio - known.ratio) * 0.3;
}

/** The label of the closest known item, or undefined when none is close or two are equally close. */
function closest<T extends { readonly label: string }>(
  known: readonly T[],
  difference: (item: T) => number,
  limit: number,
): string | undefined {
  let best = Infinity;
  let label: string | undefined;
  let other = Infinity;
  for (const item of known) {
    const d = difference(item);
    if (item.label === label) best = Math.min(best, d);
    else if (d < best) {
      other = best;
      best = d;
      label = item.label;
    } else other = Math.min(other, d);
  }
  return best <= limit && other - best >= CLEAR_WIN ? label : undefined;
}

/** The text in a box, "" when there is none, or undefined when a letter isn't certain. */
export function readShapes(crop: Crop, known: readonly KnownShape[], ink: Ink = "light"): string | undefined {
  let text = "";
  for (const shape of findShapes(crop, ink)) {
    if (shape.cut) return undefined;
    if (shape.colon === true) {
      text += ":";
      continue;
    }
    const label = closest(known, (item) => shapeDifference(shape, item), SHAPE_LIMIT);
    if (label === undefined) return undefined;
    text += label;
  }
  return text;
}

/** Learns the letters of a box whose text is known. Throws when the count doesn't match. */
export function learnShapes(crop: Crop, text: string, ink: Ink = "light"): KnownShape[] {
  const letters = [...text.replaceAll(/[\s:]/g, "")];
  const shapes = findShapes(crop, ink).filter((shape) => shape.colon !== true);
  if (shapes.length !== letters.length) {
    throw new Error(
      `The box shows ${shapes.length} separate ${shapes.length === 1 ? "letter" : "letters"}, but the text has ${letters.length}. Fit the box to the text, or set ink to ${ink === "light" ? "dark" : "light"}.`,
    );
  }
  if (shapes.some((shape) => shape.cut)) throw new Error("A letter is cut off by the edge of the box. Make the box a little bigger.");
  return shapes.map((shape, index) => toKnownShape(letters[index] ?? "", shape));
}

/**
 * What a text means as a value. Whole numbers and clocks such as 2:45 (in seconds) become numbers, so
 * conditions can compare them. With a range, only a number inside it counts, and letters that look like
 * digits are read as digits.
 */
export function textValue(text: string, range?: readonly [number, number]): string | number | undefined {
  const plain = range === undefined ? text : text.replaceAll(/\s/g, "").replaceAll(/[oO]/g, "0").replaceAll(/[lI|]/g, "1");
  if (/^\d{1,15}(:\d\d){0,2}$/.test(plain)) {
    const number = plain.split(":").reduce((sum, part) => sum * 60 + Number(part), 0);
    return range !== undefined && (number < range[0] || number > range[1]) ? undefined : number;
  }
  return range === undefined && text !== "" ? text : undefined;
}

/** True when nothing worth reading again changed. Video of a still screen flickers a little. */
export function sameCrop(a: Crop, b: Crop): boolean {
  if (a.width !== b.width || a.height !== b.height) return false;
  let changed = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    const apart =
      Math.abs((a.data[i] ?? 0) - (b.data[i] ?? 0)) +
      Math.abs((a.data[i + 1] ?? 0) - (b.data[i + 1] ?? 0)) +
      Math.abs((a.data[i + 2] ?? 0) - (b.data[i + 2] ?? 0));
    if (apart > 60 && ++changed > 3) return false;
  }
  return true;
}

/** A box scaled down to 16 x 16 as hex colours, for comparing pictures. */
export function pictureCells(crop: Crop): string {
  let cells = "";
  for (let row = 0; row < PICTURE_SIDE; row++) {
    for (let column = 0; column < PICTURE_SIDE; column++) {
      const x0 = Math.floor((column * crop.width) / PICTURE_SIDE);
      const x1 = Math.max(x0 + 1, Math.floor(((column + 1) * crop.width) / PICTURE_SIDE));
      const y0 = Math.floor((row * crop.height) / PICTURE_SIDE);
      const y1 = Math.max(y0 + 1, Math.floor(((row + 1) * crop.height) / PICTURE_SIDE));
      const sum = [0, 0, 0];
      let count = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const at = (y * crop.width + x) * 4;
          for (let c = 0; c < 3; c++) sum[c] = (sum[c] ?? 0) + (crop.data[at + c] ?? 0);
          count++;
        }
      }
      for (const channel of sum) cells += Math.round(channel / Math.max(1, count)).toString(16).padStart(2, "0");
    }
  }
  return cells;
}

/** 0 for the same picture, 1 for black against white. Overall brightness counts less than structure. */
export function pictureDifference(a: string, b: string): number {
  const length = Math.min(a.length, b.length) / 2;
  if (length === 0) return 1;
  const diffs: number[] = [];
  let shift = 0;
  for (let i = 0; i < length; i++) {
    const d = Number.parseInt(a.slice(i * 2, i * 2 + 2), 16) - Number.parseInt(b.slice(i * 2, i * 2 + 2), 16);
    diffs.push(d);
    shift += d / length;
  }
  const structure = diffs.reduce((sum, d) => sum + Math.abs(d - shift), 0) / length;
  return (structure + Math.abs(shift) * 0.35) / 255;
}

export function readPicture(crop: Crop, known: readonly KnownPicture[]): string | undefined {
  const cells = pictureCells(crop);
  return closest(known, (item) => pictureDifference(cells, item.cells), PICTURE_LIMIT);
}

/** True when two learned items could not be told apart when reading. */
export function sameLook(a: KnownShape | KnownPicture, b: KnownShape | KnownPicture): boolean {
  if ("ratio" in a && "ratio" in b) {
    const cells = Float32Array.from(a.cells, (cell) => Number.parseInt(cell, 16) / 15);
    return shapeDifference({ ratio: a.ratio, cells }, b) < SAME_SHAPE;
  }
  return !("ratio" in a) && !("ratio" in b) && pictureDifference(a.cells, b.cells) < CLEAR_WIN * 2;
}

export type Rgb = readonly [number, number, number];

function near(crop: Crop, at: number, color: Rgb, tolerance: number): boolean {
  return color.every((want, c) => Math.abs((crop.data[at * 4 + c] ?? 0) - want) <= tolerance);
}

/** True when most of the box has the colour. */
export function readColor(crop: Crop, color: Rgb, tolerance: number): boolean {
  const total = crop.width * crop.height;
  let hits = 0;
  for (let i = 0; i < total; i++) if (near(crop, i, color, tolerance)) hits++;
  return hits > total / 2;
}

/** How full a bar is from its left (or bottom) end, 0 to 100. */
export function readBar(crop: Crop, color: Rgb, tolerance: number, upright: boolean): number {
  const steps = upright ? crop.height : crop.width;
  const across = upright ? crop.width : crop.height;
  let filled = 0;
  for (let step = 0; step < steps; step++) {
    let hits = 0;
    for (let i = 0; i < across; i++) {
      const at = upright ? (crop.height - 1 - step) * crop.width + i : i * crop.width + step;
      if (near(crop, at, color, tolerance)) hits++;
    }
    if (hits * 2 > across) filled = step + 1;
  }
  return Math.round((filled / Math.max(1, steps)) * 100);
}
