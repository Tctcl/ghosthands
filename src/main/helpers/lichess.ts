import type { UiNode } from "../ui-tree.js";

export const LICHESS_PACKAGE = "org.lichess.mobileV2";

export interface LichessScreen {
  /** The computer opponent, such as "Stockfish level 3". Undefined when a person could be playing. */
  readonly computer: string | undefined;
  /** The moves shown, by their number in the game: 1 is white's first, 2 black's first. */
  readonly moves: ReadonlyMap<number, string>;
  /** Text of a message over the board, such as "Victory, Checkmate". */
  readonly message: string | undefined;
}

const MOVE = /^(O-O(-O)?|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](=[QRBN])?)[+#]?$/;

/** Reads the text Lichess gives to screen readers. The board itself isn't part of it. */
export function readLichess(nodes: readonly UiNode[]): LichessScreen {
  const names = nodes
    .filter((node) => node.packageName === LICHESS_PACKAGE && node.visibleToUser)
    .map((node) => ({ name: (node.description === "" ? node.text : node.description).trim() }))
    .filter(({ name }) => name !== "");
  // Only the app's own engines count. Any doubt means a person may be playing, and then help is not allowed.
  const bot = names.findIndex(({ name }) => name === "BOT");
  const computer = bot < 0 ? undefined : names.slice(bot + 1, bot + 5).find(({ name }) => /^(Stockfish|Maia)\b/.test(name))?.name;

  const moves = new Map<number, string>();
  const early: string[] = [];
  let next: number | undefined;
  for (const { name } of names) {
    const turn = /^(\d{1,3})\.$/.exec(name);
    if (turn !== null) {
      next = Number(turn[1]) * 2 - 1;
      // Moves cut off from their number at the left edge come right before it.
      early.toReversed().forEach((move, index) => moves.set(Number(turn[1]) * 2 - 2 - index, move));
      early.length = 0;
    } else if (MOVE.test(name)) {
      if (next === undefined) early.push(name);
      else moves.set(next++, name);
    }
  }
  // The message at the end of a game hides everything else on the screen.
  const end = names.findIndex(({ name }) => /^(Victory|Defeat|Draw|Game Over)$/i.test(name));
  const message = end < 0 ? undefined : names.slice(end, end + 2).map(({ name }) => name).join(", ");
  return { computer, moves, message };
}

export const LICHESS = { package: LICHESS_PACKAGE, name: "Lichess", read: readLichess };
