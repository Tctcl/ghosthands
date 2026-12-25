/** Pixels as RGBA, 4 bytes each. */
export interface Picture {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}

/** A box in pixels. */
export interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface NetInput {
  readonly width: number;
  readonly height: number;
  /** Three planes: blue, green, red. */
  readonly data: Float32Array;
}

export interface LineText {
  readonly text: string;
  /** How sure the model is of its least certain letter, 0 to 1. */
  readonly certainty: number;
}

const range = (from: number, to: number): string => String.fromCodePoint(...Array.from({ length: to - from + 1 }, (_, i) => from + i));

/** What latin_PP-OCRv5_mobile_rec can write, in the order of its outputs, from the model's inference.yml. */
const CHARACTERS = [
  ...(range(0x30, 0x39) + range(0x41, 0x5a) + range(0x61, 0x7a) + range(0xc0, 0x24f)),
  ...(
    "!\"#$%&'()*+,-./:;<=>?@[\\" +
    "]_`{|}^~\u00a9\u00ae\u2109\u2116\u2126\u212e\u2122\u2206\u2713\u2714\u2717\u2718\u2715\u2611\u2612\u25cf" +
    "\u25aa\u25ab\u25fc\u25b6\u25c0\u2b06\u00a4\u00a6\u00a7\u00a8\u00aa\u00ab\u00ac\u00af\u00b0\u00b2\u00b3\u00b4\u00b5\u00b6\u00b8\u00b9\u00ba\u00bb" +
    "\u00bc\u00bd\u00be\u00bf\u00d7\u2010\u2011\u2012\u2014\u2015\u2016\u2017\u2018\u2019\u201a\u201b\u201c\u201d\u201e\u201f\u2020\u2021\u2023\u2024" +
    "\u2026\u2027\u2030\u2034\u2035\u2036\u2037\u2038\u2039\u203a\u203b\u203c\u203d\u203e\u2212\u20a4\u20a1\u20b9\u20bd\u20b4\u20bf\u00a2\u20ac\u00a3" +
    "\u00a5\u2160\u2161\u2162\u2163\u2164\u2165\u2166\u2167\u2168\u2169\u216a\u216b\u2170\u2171\u2172\u2173\u2174\u2175\u2176\u2177\u2178\u2179\u217a" +
    "\u217b\u2780\u2781\u2782\u2783\u2784\u2785\u2786\u2787\u2788\u2789\u278a\u278b\u278c\u278d\u278e\u278f\u2790\u2791\u2792\u2793\u2776\u2777\u2778" +
    "\u2779\u277a\u277b\u277c\u277d\u277e\u277f\u2460\u2461\u2462\u2463\u2464\u2465\u2466\u2467\u2468\u2469\u2191\u2192\u2193\u2195\u2190\u2194\u21d2" +
    "\u21d0\u21d4\u2200\u2203\u2204\u2234\u2235\u221d\u221e\u2229\u222a\u2202\u222b\u222c\u222d\u222e\u222f\u2230\u2211\u220f\u221a\u221b\u221c\u2231" +
    "\u2232\u2233\u2236\u2237\u223c\u2216\u2217\u2248\u2260\u2261\u2264\u2265\u2282\u2283\u22a5\u22be\u22bf\u25a1\u2225\u220b\u0192\u2032\u2033\u00c0" +
    "\u00c1\u00c2\u00c3\u00c4\u00c5\u00c6\u00c7\u00c8\u00c9\u00ca\u00cb\u00cc\u00cd\u00ce\u00cf\u00d0\u00d1\u00d2\u00d3\u00d4\u00d5\u00d6\u00d8\u00d9" +
    "\u00da\u00db\u00dc\u00dd\u00de\u00e0\u00e1\u00e2\u00e3\u00e4\u00e5\u00e6\u00e7\u00e8\u00e9\u00ea\u00eb\u00ec\u00ed\u00ee\u00ef\u00f0\u00f1\u00f2" +
    "\u00f3\u00f4\u00f5\u00f6\u00f8\u00f9\u00fa\u00fb\u00fc\u00fd\u00fe\u00ff\u0391\u0392\u0393\u0394\u0395\u0396\u0397\u0398\u0399\u039a\u039b\u039c" +
    "\u039d\u039e\u039f\u03a0\u03a1\u03a3\u03a4\u03a5\u03a6\u03a7\u03a8\u03a9\u03b1\u03b2\u03b3\u03b4\u03b5\u03b6\u03b7\u03b8\u03b9\u03ba\u03bb\u03bc" +
    "\u03bd\u03be\u03bf\u03c0\u03c1\u03c3\u03c2\u03c4\u03c5\u03c6\u03c7\u03c8\u03c9\u212b\u210f\u2300\u237a\u2375𝑢𝜓\u0966\u2025\ufe3d\ufe65" +
    "\u2022\u00f7\u2215\u2219\u22c5\u00b7\u00b1\u2213\u221f\u2220\u2221\u2222\u2127\u263a"),
];
/** Output 0 means "nothing", and the last one is a space. */
export const CLASSES = CHARACTERS.length + 2;

const LINE_HEIGHT = 48;
const MAX_LINE_WIDTH = 1600;
/** The longer side of the picture in which lines are searched. */
const FIND_SIDE = 960;
const FIND_THRESHOLD = 0.3;
const FIND_CERTAINTY = 0.6;
/** The model marks the middle of a line. This grows the box back to the whole letters. */
const GROW = 1.25;

/** Bilinear scaling to blue, green and red planes. Averages when shrinking a lot, so thin letters stay. */
function toPlanes(picture: Picture, box: Box, width: number, height: number, mean: readonly number[], spread: readonly number[]): Float32Array {
  const out = new Float32Array(width * height * 3);
  const { data } = picture;
  const sx = box.width / width;
  const sy = box.height / height;
  const nx = Math.max(1, Math.round(sx));
  const ny = Math.max(1, Math.round(sy));
  const lastX = picture.width - 1;
  const lastY = picture.height - 1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const sum = [0, 0, 0];
      for (let j = 0; j < ny; j++) {
        const py = Math.min(lastY, Math.max(0, box.top + (y + (j + 0.5) / ny) * sy - 0.5));
        const y0 = Math.floor(py);
        const fy = py - y0;
        const y1 = Math.min(lastY, y0 + 1);
        for (let i = 0; i < nx; i++) {
          const px = Math.min(lastX, Math.max(0, box.left + (x + (i + 0.5) / nx) * sx - 0.5));
          const x0 = Math.floor(px);
          const fx = px - x0;
          const x1 = Math.min(lastX, x0 + 1);
          for (let c = 0; c < 3; c++) {
            const at = (row: number, column: number): number => data[(row * picture.width + column) * 4 + c] ?? 0;
            sum[c] = (sum[c] ?? 0) + (at(y0, x0) * (1 - fx) + at(y0, x1) * fx) * (1 - fy) + (at(y1, x0) * (1 - fx) + at(y1, x1) * fx) * fy;
          }
        }
      }
      for (let c = 0; c < 3; c++) {
        // The model was trained on blue, green, red.
        const value = (sum[2 - c] ?? 0) / (nx * ny * 255);
        out[c * width * height + y * width + x] = (value - (mean[c] ?? 0)) / (spread[c] ?? 1);
      }
    }
  }
  return out;
}

/** One line of text, scaled the way the reading model expects it. */
export function lineInput(picture: Picture, box: Box = { left: 0, top: 0, width: picture.width, height: picture.height }): NetInput {
  const width = Math.max(16, Math.min(MAX_LINE_WIDTH, Math.ceil((LINE_HEIGHT * box.width) / box.height)));
  return { width, height: LINE_HEIGHT, data: toPlanes(picture, box, width, LINE_HEIGHT, [0.5, 0.5, 0.5], [0.5, 0.5, 0.5]) };
}

/** Turns the reading model's output (steps x classes) into text. */
export function readLine(scores: Float32Array, classes = CLASSES): LineText {
  let text = "";
  let certainty = 1;
  let before = 0;
  let current = 0;
  const finish = (): void => {
    if (before !== 0) certainty = Math.min(certainty, current);
  };
  for (let start = 0; start + classes <= scores.length; start += classes) {
    let best = 0;
    let score = -Infinity;
    for (let i = 0; i < classes; i++) {
      const value = scores[start + i] ?? 0;
      if (value > score) {
        score = value;
        best = i;
      }
    }
    if (best === before) {
      current = Math.max(current, score);
      continue;
    }
    finish();
    if (best !== 0) text += CHARACTERS[best - 1] ?? " ";
    before = best;
    current = score;
  }
  finish();
  const trimmed = text.trim();
  return { text: trimmed, certainty: trimmed === "" ? 0 : certainty };
}

/** The whole picture, scaled the way the finding model expects it. */
export function finderInput(picture: Picture): NetInput {
  const scale = Math.min(1, FIND_SIDE / Math.max(picture.width, picture.height));
  const fit = (side: number): number => Math.max(32, Math.round((side * scale) / 32) * 32);
  const width = fit(picture.width);
  const height = fit(picture.height);
  const box = { left: 0, top: 0, width: picture.width, height: picture.height };
  return { width, height, data: toPlanes(picture, box, width, height, [0.485, 0.456, 0.406], [0.229, 0.224, 0.225]) };
}

/** The boxes of text lines in the finding model's output, top to bottom, in pixels of the picture. */
export function findLines(map: Float32Array, width: number, height: number, picture: { readonly width: number; readonly height: number }): Box[] {
  const seen = new Uint8Array(width * height);
  const boxes: Box[] = [];
  for (let start = 0; start < seen.length; start++) {
    if (seen[start] === 1 || (map[start] ?? 0) <= FIND_THRESHOLD) continue;
    seen[start] = 1;
    const pixels = [start];
    let left = width;
    let right = 0;
    let top = height;
    let bottom = 0;
    let sum = 0;
    for (let next = 0; next < pixels.length; next++) {
      const p = pixels[next] ?? 0;
      const x = p % width;
      const y = (p - x) / width;
      sum += map[p] ?? 0;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      const visit = (q: number): void => {
        if (seen[q] === 1 || (map[q] ?? 0) <= FIND_THRESHOLD) return;
        seen[q] = 1;
        pixels.push(q);
      };
      if (x > 0) visit(p - 1);
      if (x < width - 1) visit(p + 1);
      if (y > 0) visit(p - width);
      if (y < height - 1) visit(p + width);
    }
    const w = right - left + 1;
    const h = bottom - top + 1;
    if (w < 3 || h < 3 || sum / pixels.length < FIND_CERTAINTY) continue;
    const grow = (w * h * GROW) / (2 * (w + h));
    const x0 = Math.max(0, left - grow);
    const y0 = Math.max(0, top - grow);
    const x1 = Math.min(width, right + 1 + grow);
    const y1 = Math.min(height, bottom + 1 + grow);
    const sx = picture.width / width;
    const sy = picture.height / height;
    boxes.push({ left: x0 * sx, top: y0 * sy, width: (x1 - x0) * sx, height: (y1 - y0) * sy });
  }
  return inReadingOrder(boxes);
}

/** Top to bottom, and left to right within a row. */
function inReadingOrder(boxes: readonly Box[]): Box[] {
  const rows: { middle: number; height: number; boxes: Box[] }[] = [];
  for (const box of boxes.toSorted((a, b) => a.top + a.height / 2 - (b.top + b.height / 2))) {
    const middle = box.top + box.height / 2;
    const row = rows.at(-1);
    if (row !== undefined && middle - row.middle < Math.min(row.height, box.height) / 2) row.boxes.push(box);
    else rows.push({ middle, height: box.height, boxes: [box] });
  }
  return rows.flatMap((row) => row.boxes.toSorted((a, b) => a.left - b.left));
}
