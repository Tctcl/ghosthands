/**
 * The rules of chess, for reading and checking moves in games against the computer. Squares are
 * 0 (a8) to 63 (h1). Pieces are 1 to 6 for pawn, knight, bishop, rook, queen, king; black's are negative.
 */
export interface Position {
  readonly board: Int8Array;
  readonly white: boolean;
  /** Who can still castle, such as "KQkq". */
  readonly castling: string;
  /** The square behind a pawn that just moved two squares, or -1. */
  readonly passant: number;
}

export interface Move {
  readonly from: number;
  readonly to: number;
  /** The piece a pawn turns into, 2 to 5, or 0. */
  readonly promotion: number;
}

const LETTERS = ".PNBRQK";
const VALUES = [0, 1, 3, 3, 5, 9, 0];
const MATE = 1000;
const DIAGONAL = [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const;
const STRAIGHT = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
const LEAPS = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]] as const;

const SQUARES = Array.from({ length: 64 }, (_, index) => index);
const step = (from: number, dx: number, dy: number): number | undefined => {
  const x = (from & 7) + dx;
  const y = (from >> 3) + dy;
  return x < 0 || x > 7 || y < 0 || y > 7 ? undefined : y * 8 + x;
};
const ray = (from: number, dx: number, dy: number): number[] => {
  const squares: number[] = [];
  for (let at = step(from, dx, dy); at !== undefined; at = step(at, dx, dy)) squares.push(at);
  return squares;
};
const DIAGONALS = SQUARES.map((from) => DIAGONAL.map(([x, y]) => ray(from, x, y)));
const STRAIGHTS = SQUARES.map((from) => STRAIGHT.map(([x, y]) => ray(from, x, y)));
const KNIGHTS = SQUARES.map((from) => LEAPS.flatMap(([x, y]) => step(from, x, y) ?? []));
const KINGS = SQUARES.map((from) => [...DIAGONAL, ...STRAIGHT].flatMap(([x, y]) => step(from, x, y) ?? []));

export const squareName = (square: number): string => `${"abcdefgh"[square & 7] ?? ""}${8 - (square >> 3)}`;
export const squareAt = (name: string): number => (8 - Number(name[1])) * 8 + "abcdefgh".indexOf(name[0] ?? "");
export const pieceAt = (position: Position, square: number): number => position.board[square] ?? 0;

/** The board as 64 letters from a8 to h1, upper case for white, "." for empty. */
export function placement(board: Int8Array): string {
  return Array.from(board, (piece) => {
    const letter = LETTERS[Math.abs(piece)] ?? ".";
    return piece < 0 ? letter.toLowerCase() : letter;
  }).join("");
}

export function boardFrom(letters: string): Int8Array {
  return Int8Array.from([...letters], (letter) => {
    const kind = LETTERS.indexOf(letter.toUpperCase());
    return letter === "." ? 0 : letter === letter.toUpperCase() ? kind : -kind;
  });
}

export function startPosition(): Position {
  return { board: boardFrom(`rnbqkbnr${"p".repeat(8)}${".".repeat(32)}${"P".repeat(8)}RNBQKBNR`), white: true, castling: "KQkq", passant: -1 };
}

function attacked(board: Int8Array, square: number, byWhite: boolean): boolean {
  const sign = byWhite ? 1 : -1;
  for (const at of KNIGHTS[square] ?? []) if (board[at] === 2 * sign) return true;
  for (const at of KINGS[square] ?? []) if (board[at] === 6 * sign) return true;
  for (const side of [-1, 1]) {
    const at = step(square, side, sign);
    if (at !== undefined && board[at] === sign) return true;
  }
  const slides = (rays: readonly (readonly number[])[], kind: number): boolean => {
    for (const squares of rays) {
      for (const at of squares) {
        const piece = board[at] ?? 0;
        if (piece === 0) continue;
        if (piece === kind * sign || piece === 5 * sign) return true;
        break;
      }
    }
    return false;
  };
  return slides(DIAGONALS[square] ?? [], 3) || slides(STRAIGHTS[square] ?? [], 4);
}

export function inCheck(position: Position, white = position.white): boolean {
  const king = position.board.indexOf(white ? 6 : -6);
  return king >= 0 && attacked(position.board, king, !white);
}

/** Every move by the way the pieces move, before looking at the own king. */
function roughMoves(position: Position, capturesOnly: boolean): Move[] {
  const { board, white } = position;
  const sign = white ? 1 : -1;
  const moves: Move[] = [];
  const add = (from: number, to: number): void => void moves.push({ from, to, promotion: 0 });
  for (let from = 0; from < 64; from++) {
    const kind = (board[from] ?? 0) * sign;
    if (kind <= 0) continue;
    if (kind === 1) {
      const pawn = (to: number): void => {
        if (to < 8 || to > 55) for (const promotion of [5, 2, 4, 3]) moves.push({ from, to, promotion });
        else add(from, to);
      };
      const ahead = from - 8 * sign;
      if (board[ahead] === 0 && (!capturesOnly || ahead < 8 || ahead > 55)) {
        pawn(ahead);
        const far = ahead - 8 * sign;
        if (!capturesOnly && from >> 3 === (white ? 6 : 1) && board[far] === 0) add(from, far);
      }
      for (const side of [-1, 1]) {
        const to = step(from, side, -sign);
        if (to !== undefined && ((board[to] ?? 0) * sign < 0 || to === position.passant)) pawn(to);
      }
      continue;
    }
    if (kind === 2 || kind === 6) {
      for (const to of (kind === 2 ? KNIGHTS : KINGS)[from] ?? []) {
        const target = (board[to] ?? 0) * sign;
        if (target < 0 || (target === 0 && !capturesOnly)) add(from, to);
      }
    }
    const rays = [...(kind === 3 || kind === 5 ? (DIAGONALS[from] ?? []) : []), ...(kind === 4 || kind === 5 ? (STRAIGHTS[from] ?? []) : [])];
    for (const squares of rays) {
      for (const to of squares) {
        const target = (board[to] ?? 0) * sign;
        if (target < 0 || (target === 0 && !capturesOnly)) add(from, to);
        if (target !== 0) break;
      }
    }
    if (kind === 6 && !capturesOnly && from === (white ? 60 : 4) && !attacked(board, from, !white)) {
      const free = (...squares: number[]): boolean => squares.every((at) => board[at] === 0);
      const safe = (...squares: number[]): boolean => squares.every((at) => !attacked(board, at, !white));
      const [short, long] = white ? ["K", "Q"] : ["k", "q"];
      if (position.castling.includes(short ?? "") && free(from + 1, from + 2) && safe(from + 1, from + 2)) add(from, from + 2);
      if (position.castling.includes(long ?? "") && free(from - 1, from - 2, from - 3) && safe(from - 1, from - 2)) add(from, from - 2);
    }
  }
  return moves;
}

const CASTLING_SQUARES: readonly (readonly [number, string])[] = [[60, "KQ"], [4, "kq"], [63, "K"], [56, "Q"], [7, "k"], [0, "q"]];

export function play(position: Position, move: Move): Position {
  const board = position.board.slice();
  const piece = board[move.from] ?? 0;
  const sign = position.white ? 1 : -1;
  board[move.from] = 0;
  board[move.to] = move.promotion === 0 ? piece : move.promotion * sign;
  let passant = -1;
  if (Math.abs(piece) === 1) {
    if (move.to === position.passant) board[move.to + 8 * sign] = 0;
    if (Math.abs(move.to - move.from) === 16) passant = (move.to + move.from) / 2;
  }
  if (Math.abs(piece) === 6 && Math.abs(move.to - move.from) === 2) {
    const short = move.to > move.from;
    board[short ? move.to - 1 : move.to + 1] = 4 * sign;
    board[short ? move.to + 1 : move.to - 2] = 0;
  }
  let castling = position.castling;
  for (const [square, rights] of CASTLING_SQUARES) {
    if (move.from === square || move.to === square) for (const right of rights) castling = castling.replace(right, "");
  }
  return { board, white: !position.white, castling, passant };
}

export function legalMoves(position: Position, capturesOnly = false): Move[] {
  return roughMoves(position, capturesOnly).filter((move) => !inCheck(play(position, move), position.white));
}

/** A move in the usual notation, such as "Nxf3+". */
export function moveName(position: Position, move: Move): string {
  const kind = Math.abs(pieceAt(position, move.from));
  const after = play(position, move);
  const ending = inCheck(after) ? (legalMoves(after).length === 0 ? "#" : "+") : "";
  if (kind === 6 && Math.abs(move.to - move.from) === 2) return `${move.to > move.from ? "O-O" : "O-O-O"}${ending}`;
  const from = squareName(move.from);
  const captures = pieceAt(position, move.to) !== 0 || (kind === 1 && (move.to & 7) !== (move.from & 7));
  let origin = kind === 1 && captures ? (from[0] ?? "") : "";
  if (kind !== 1) {
    const same = legalMoves(position).filter(
      (other) => other.to === move.to && other.from !== move.from && pieceAt(position, other.from) === pieceAt(position, move.from),
    );
    if (same.length > 0) {
      const names = same.map((other) => squareName(other.from));
      if (!names.some((name) => name[0] === from[0])) origin = from[0] ?? "";
      else origin = names.some((name) => name[1] === from[1]) ? from : (from[1] ?? "");
    }
  }
  const promotion = move.promotion === 0 ? "" : `=${LETTERS[move.promotion] ?? ""}`;
  return `${kind === 1 ? "" : (LETTERS[kind] ?? "")}${origin}${captures ? "x" : ""}${squareName(move.to)}${promotion}${ending}`;
}

const bare = (name: string): string => name.replace(/[+#!?]+$/g, "").replaceAll("0", "O");

/** Finds a move by its name, such as "Nf3", or by its squares, such as "g1f3". */
export function findMove(position: Position, name: string): Move | undefined {
  const wanted = bare(name.trim());
  const moves = legalMoves(position);
  const squares = /^([a-h][1-8])([a-h][1-8])([qrbn])?$/.exec(wanted);
  if (squares !== null) {
    const promotion = squares[3] === undefined ? undefined : LETTERS.indexOf(squares[3].toUpperCase());
    return moves.find(
      (move) =>
        squareName(move.from) === squares[1] &&
        squareName(move.to) === squares[2] &&
        (move.promotion === 0 || move.promotion === (promotion ?? 5)),
    );
  }
  return moves.find((move) => bare(moveName(position, move)) === wanted);
}

/** Pieces counted for the side to move: a pawn is 1, a rook 5. */
export function material(position: Position): number {
  let sum = 0;
  for (const piece of position.board) sum += Math.sign(piece) * (VALUES[Math.abs(piece)] ?? 0);
  return position.white ? sum : -sum;
}

interface Budget {
  left: number;
}

/** Counts pieces a few moves ahead. It knows nothing about good positions, so it can warn but not play. */
function search(position: Position, depth: number, low: number, high: number, budget: Budget): number {
  budget.left--;
  const standing = material(position);
  const check = inCheck(position);
  if (budget.left <= 0 || depth < -4) return standing;
  const quiet = depth <= 0 && !check;
  let best = quiet ? standing : -Infinity;
  if (best >= high) return best;
  const moves = legalMoves(position, quiet);
  if (moves.length === 0) return quiet ? standing : check ? -MATE - depth : 0;
  const worth = (move: Move): number => VALUES[Math.abs(pieceAt(position, move.to))] ?? 0;
  moves.sort((a, b) => worth(b) - worth(a));
  for (const move of moves) {
    best = Math.max(best, -search(play(position, move), depth - 1, -high, -Math.max(low, best), budget));
    if (best >= high) break;
  }
  return best;
}

export interface MoveCheck {
  /** What the move loses that another move would keep, or undefined when nothing was found. */
  readonly warning: string | undefined;
  /** The reply that hurts most. */
  readonly reply: Move | undefined;
}

function lossName(loss: number): string {
  if (loss >= MATE / 2) return "This allows checkmate";
  if (loss >= 8) return "This loses the queen";
  if (loss >= 5) return "This loses a rook";
  if (loss >= 3) return "This loses a piece";
  return "This loses two pawns' worth";
}

/** Looks whether a move gives away pieces without need. It sees a few moves ahead, not more. */
export function checkMove(position: Position, move: Move, nodes = 25_000): MoveCheck {
  const after = play(position, move);
  const replies = legalMoves(after);
  if (replies.length === 0) return { warning: undefined, reply: undefined };
  const budget = { left: nodes };
  let worst = -Infinity;
  let reply: Move | undefined;
  for (const candidate of replies) {
    const value = -search(play(after, candidate), 2, -Infinity, -worst, budget);
    if (value > worst) [worst, reply] = [value, candidate];
  }
  const loss = worst + material(position);
  // One pawn is often a fair price in chess, so only bigger losses count.
  if (loss <= 1 || reply === undefined) return { warning: undefined, reply };
  // A loss that can't be avoided is no reason to hold a move back.
  const others = { left: nodes };
  const better = legalMoves(position).some((other) => {
    if (other.from === move.from && other.to === move.to) return false;
    return -search(play(position, other), 3, -Infinity, worst, others) > -worst;
  });
  if (!better || others.left <= 0) return { warning: undefined, reply };
  return { warning: `${lossName(loss)} after ${moveName(after, reply)}.`, reply };
}

/** The board for an agent to read, from white's side. */
export function boardText(position: Position): string {
  const letters = placement(position.board);
  const rows = [0, 1, 2, 3, 4, 5, 6, 7].map((row) => `${8 - row} ${letters.slice(row * 8, row * 8 + 8).split("").join(" ")}`);
  return [...rows, "  a b c d e f g h"].join("\n");
}
