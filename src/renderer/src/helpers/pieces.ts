export interface TrackedPiece {
  readonly id: number;
  readonly letter: string;
  /** 0 (a8) to 63 (h1). */
  readonly square: number;
}

/**
 * Follows pieces from one board to the next, so a moved piece slides instead of jumping.
 * Pieces that stayed keep their id first, then the rest are matched by kind.
 */
export function trackPieces(before: readonly TrackedPiece[], board: string): TrackedPiece[] {
  const standing = [...board].flatMap((letter, square) => (letter === "." ? [] : [{ letter, square }]));
  const stayed = new Map(before.filter(({ letter, square }) => board[square] === letter).map((piece) => [piece.square, piece]));
  const left = before.filter((piece) => stayed.get(piece.square) !== piece);
  let next = Math.max(0, ...before.map(({ id }) => id)) + 1;
  return standing
    .map(({ letter, square }) => {
      const same = stayed.get(square);
      if (same !== undefined) return same;
      const from = left.findIndex((piece) => piece.letter === letter);
      const [moved] = from < 0 ? [] : left.splice(from, 1);
      return { id: moved?.id ?? next++, letter, square };
    })
    .toSorted((a, b) => a.id - b.id);
}

/** Where a square is drawn, in squares from the top left. */
export function placeOf(square: number, turned: boolean): { readonly x: number; readonly y: number } {
  const seen = turned ? 63 - square : square;
  return { x: seen & 7, y: seen >> 3 };
}
