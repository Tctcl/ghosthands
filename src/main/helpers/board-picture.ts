import type { Crop } from "../../shared/adapters/readers.js";

/** One square of the board: how each point differs from the square's own colour. */
export interface Cell {
  /** Point by point: "0" like the square, "1" darker, "2" brighter. */
  readonly shape: string;
  readonly occupied: boolean;
  readonly bright: boolean;
}

export const CELL = 24;
export const BOARD_PIXELS = CELL * 8;
const EDGE = 2;

const light = (picture: Crop, x: number, y: number): number => {
  const at = (y * picture.width + x) * 4;
  return (picture.data[at] ?? 0) * 0.3 + (picture.data[at + 1] ?? 0) * 0.6 + (picture.data[at + 2] ?? 0) * 0.1;
};
const median = (values: number[]): number => values.toSorted((a, b) => a - b)[values.length >> 1] ?? 0;

/**
 * Finds a chess board as wide as the picture by its corners: light and dark squares take turns.
 * Returns the board's top edge in pixels.
 */
export function findBoard(picture: Crop): number | undefined {
  const cell = picture.width / 8;
  const inset = Math.max(1, Math.round(cell * 0.06));
  const scores: number[] = [];
  for (let top = 0; top + picture.width <= picture.height; top++) {
    const values: [number[], number[]] = [[], []];
    for (let row = 0; row < 8; row++) {
      for (let column = 0; column < 8; column++) {
        const [x, y] = [column * cell, top + row * cell];
        const corners = [
          light(picture, Math.floor(x + inset), Math.floor(y + inset)),
          light(picture, Math.ceil(x + cell - 1 - inset), Math.floor(y + inset)),
          light(picture, Math.floor(x + inset), Math.ceil(y + cell - 1 - inset)),
          light(picture, Math.ceil(x + cell - 1 - inset), Math.ceil(y + cell - 1 - inset)),
        ];
        values[(row + column) % 2 === 0 ? 0 : 1].push(...corners);
      }
    }
    const [bright, dark] = values;
    // Letters, pieces and highlights spoil some corners. Most of them must still agree.
    const middle = (median(bright) + median(dark)) / 2;
    const right = bright.filter((value) => value > middle).length + dark.filter((value) => value < middle).length;
    scores.push(median(bright) - median(dark) < 15 ? 0 : right / 256);
  }
  const best = Math.max(0, ...scores);
  if (best < 0.88) return undefined;
  const good = scores.flatMap((score, top) => (score >= best - 0.015 ? [top] : []));
  return good[good.length >> 1];
}

/** Cuts a picture of just the board, BOARD_PIXELS wide and high, into its 64 squares. */
export function readCells(picture: Crop): Cell[] {
  return Array.from({ length: 64 }, (_, index) => {
    const [left, top] = [(index & 7) * CELL, (index >> 3) * CELL];
    const far = CELL - 1 - EDGE;
    const own = [0, 1, 2].map((channel) =>
      median(
        [[EDGE, EDGE], [far, EDGE], [EDGE, far], [far, far]].map(
          ([x = 0, y = 0]) => picture.data[((top + y) * picture.width + left + x) * 4 + channel] ?? 0,
        ),
      ),
    );
    const ownLight = (own[0] ?? 0) * 0.3 + (own[1] ?? 0) * 0.6 + (own[2] ?? 0) * 0.1;
    let shape = "";
    let [dark, bright] = [0, 0];
    for (let y = EDGE; y < CELL - EDGE; y++) {
      for (let x = EDGE; x < CELL - EDGE; x++) {
        const at = ((top + y) * picture.width + left + x) * 4;
        const difference = own.reduce((sum, value, channel) => sum + Math.abs(value - (picture.data[at + channel] ?? 0)), 0);
        const point = light(picture, left + x, top + y);
        if (difference < 60) shape += "0";
        else shape += point > ownLight ? "2" : "1";
        // Only white pieces have points this bright: the fine lines on black ones blur when they get this small.
        if (difference >= 60 && point > 200) bright++;
        else if (difference >= 60 && point < 70) dark++;
      }
    }
    const drawn = shape.length - shape.split("0").length + 1;
    return { shape, occupied: drawn > shape.length * 0.14, bright: bright > (bright + dark) * 0.12 };
  });
}

/** The share of points in which two shapes differ. */
export function shapeDistance(a: string, b: string): number {
  if (a.length !== b.length) return 1;
  let different = 0;
  for (let index = 0; index < a.length; index++) if (a.charCodeAt(index) !== b.charCodeAt(index)) different++;
  return different / a.length;
}

/** What each piece looks like, by its letter. Learned from boards whose position is known. */
export type PieceLooks = Readonly<Record<string, readonly string[]>>;

const PIECES = "PNBRQKpnbrqk";
export const knowsAll = (looks: PieceLooks): boolean => [...PIECES].every((piece) => (looks[piece]?.length ?? 0) > 0);

/** Adds pieces that weren't known, from a board that was read another way. */
export function learnPieces(looks: PieceLooks, cells: readonly Cell[], letters: string): PieceLooks {
  const learned: Record<string, readonly string[]> = { ...looks };
  cells.forEach((cell, index) => {
    const letter = letters[index] ?? ".";
    const known = learned[letter] ?? [];
    if (letter === "." || !cell.occupied || known.length >= 3) return;
    if (known.every((shape) => shapeDistance(shape, cell.shape) > 0.04)) learned[letter] = [...known, cell.shape];
  });
  return learned;
}

/** How many squares fit a known position. A king in check glows, so one square may be off. */
export function fits(cells: readonly Cell[], letters: string): number {
  return cells.filter((cell, index) => {
    const letter = letters[index] ?? ".";
    if (letter === ".") return !cell.occupied;
    return cell.occupied && cell.bright === (letter === letter.toUpperCase());
  }).length;
}

/** Names every piece by its look, or undefined when one looks like nothing known. */
export function namePieces(cells: readonly Cell[], looks: PieceLooks): string | undefined {
  const names = cells.map((cell) => {
    if (!cell.occupied) return { letter: ".", distance: 0 };
    let best = { letter: "?", distance: 1 };
    for (const letter of PIECES) {
      for (const shape of looks[letter] ?? []) {
        const distance = shapeDistance(shape, cell.shape);
        if (distance < best.distance) best = { letter, distance };
      }
    }
    return best;
  });
  const letters = names.map(({ letter }) => letter);
  const unclear = names.flatMap(({ distance }, index) => (distance > 0.16 ? [index] : []));
  // The glow around a king in check hides its shape. If exactly that king is missing, it is clear who stands there.
  const missing = ["K", "k"].filter((king) => !letters.some((letter, index) => letter === king && !unclear.includes(index)));
  const [king] = missing;
  const [square] = unclear;
  if (unclear.length === 1 && missing.length === 1 && king !== undefined && square !== undefined) letters[square] = king;
  else if (unclear.length > 0) return undefined;
  const text = letters.join("");
  return text.split("K").length === 2 && text.split("k").length === 2 ? text : undefined;
}

/** Turns the squares around, for a board seen from black's side. */
export const turned = <T>(squares: readonly T[]): T[] => squares.toReversed();
