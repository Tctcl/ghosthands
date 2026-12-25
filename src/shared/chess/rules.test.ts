import { describe, expect, it } from "vitest";
import { boardFrom, checkMove, findMove, legalMoves, moveName, placement, play, startPosition, type Position } from "./rules.js";

const count = (position: Position, depth: number): number =>
  depth === 0 ? 1 : legalMoves(position).reduce((sum, move) => sum + count(play(position, move), depth - 1), 0);

function after(names: string): Position {
  return names.split(" ").reduce((position, name) => {
    const move = findMove(position, name);
    if (move === undefined) throw new Error(`${name} isn't legal`);
    return play(position, move);
  }, startPosition());
}

const at = (rows: string, white = true, castling = ""): Position => ({ board: boardFrom(rows.replaceAll(/\s/g, "")), white, castling, passant: -1 });

describe("chess rules", () => {
  it("finds the known number of moves", () => {
    expect(count(startPosition(), 3)).toBe(8902);
    // A position made to hit castling, en passant, promotion and pins.
    const tricky = at("r...k..r p.ppqpb. bn..pnp. ...PN... .p..P... ..N..Q.p PPPBBPPP R...K..R", true, "KQkq");
    expect(count(tricky, 2)).toBe(2039);
  });

  it("names moves the usual way", () => {
    const mate = after("e4 e5 Bc4 Nc6 Qh5 Nf6");
    const move = findMove(mate, "Qxf7");
    expect(move === undefined ? "" : moveName(mate, move)).toBe("Qxf7#");
    expect(findMove(startPosition(), "g1f3")).toEqual(findMove(startPosition(), "Nf3"));
    expect(findMove(startPosition(), "Ke2")).toBeUndefined();
  });

  it("castles, takes in passing and promotes", () => {
    expect(placement(after("e4 e5 Nf3 Nf6 Bc4 Bc5 O-O").board).slice(56)).toBe("RNBQ.RK.");
    expect(placement(after("e4 a6 e5 d5 exd6").board)[27]).toBe(".");
    const pawn = at("....k... P....... ........ ........ ........ ........ ........ ....K...");
    const move = findMove(pawn, "a8=Q+");
    expect(move === undefined ? "" : placement(play(pawn, move).board)[0]).toBe("Q");
  });
});

describe("checkMove", () => {
  it("warns about a rook given away for nothing", () => {
    // From a real game: the pawn on f7 blocks the queen, so Re8+ just loses the rook.
    const position = at("......k. r.p.Rpp. p.q..... ....B..Q ..b..... ..N..... PPP..PPP ......K.");
    const bad = findMove(position, "Re8+");
    const good = findMove(position, "Qg5");
    if (bad === undefined || good === undefined) throw new Error("not legal");
    expect(checkMove(position, bad).warning).toBe("This loses a rook after Qxe8.");
    expect(checkMove(position, good).warning).toBeUndefined();
  });

  it("warns about checkmate and stays quiet about a normal opening move", () => {
    const position = after("f3 e5");
    const move = findMove(position, "g4");
    if (move === undefined) throw new Error("not legal");
    expect(checkMove(position, move).warning).toBe("This allows checkmate after Qh4#.");
    const opening = findMove(startPosition(), "e4");
    expect(opening === undefined ? "" : checkMove(startPosition(), opening).warning).toBeUndefined();
  });
});
