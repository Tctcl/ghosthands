import { describe, expect, it } from "vitest";
import { DEFAULT_ROOMS, loadRooms, roomNameProblem, saveRooms } from "./rooms";

function memory(initial?: string) {
  let value = initial ?? null;
  return {
    getItem: () => value,
    setItem: (_key: string, next: string) => {
      value = next;
    },
  };
}

describe("rooms", () => {
  it("starts with one room and keeps the ones added", () => {
    const storage = memory();
    expect(loadRooms(storage)).toEqual(DEFAULT_ROOMS);
    saveRooms(storage, ["Studio", "Games"]);
    expect(loadRooms(storage)).toEqual(["Studio", "Games"]);
  });

  it("ignores broken and repeated saved names", () => {
    expect(loadRooms(memory("{ broken"))).toEqual(DEFAULT_ROOMS);
    expect(loadRooms(memory("[]"))).toEqual(DEFAULT_ROOMS);
    expect(loadRooms(memory(JSON.stringify(["Games", 3, "games", " Work "])))).toEqual(["Games", "Work"]);
  });

  it("says why a name can't be used", () => {
    expect(roomNameProblem(["Studio"], " ")).toContain("name");
    expect(roomNameProblem(["Studio"], "studio")).toContain("already");
    expect(roomNameProblem(["Studio"], "x".repeat(25))).toContain("24");
    expect(roomNameProblem(["Studio"], "Games")).toBeUndefined();
  });
});
