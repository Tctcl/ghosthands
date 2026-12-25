import { describe, expect, it } from "vitest";
import { placeOf, trackPieces } from "./pieces";

const board = (squares: Record<number, string>): string => Array.from({ length: 64 }, (_, index) => squares[index] ?? ".").join("");

describe("trackPieces", () => {
  it("keeps a piece's id when it moves and takes", () => {
    const first = trackPieces([], board({ 10: "p", 20: "N", 30: "N" }));
    const knight = first.find(({ square }) => square === 30);
    const second = trackPieces(first, board({ 10: "N", 20: "N" }));
    expect(second).toHaveLength(2);
    expect(second.find(({ square }) => square === 10)?.id).toBe(knight?.id);
    expect(second.find(({ square }) => square === 20)?.id).toBe(first.find(({ square }) => square === 20)?.id);
  });

  it("gives a promoted pawn's queen a new id", () => {
    const first = trackPieces([], board({ 8: "P", 60: "K" }));
    const second = trackPieces(first, board({ 0: "Q", 60: "K" }));
    expect(first.map(({ id }) => id)).not.toContain(second.find(({ letter }) => letter === "Q")?.id);
  });
});

describe("placeOf", () => {
  it("turns the board around for black", () => {
    expect(placeOf(0, false)).toEqual({ x: 0, y: 0 });
    expect(placeOf(0, true)).toEqual({ x: 7, y: 7 });
  });
});
