import { describe, expect, it } from "vitest";
import { diffLines } from "./line-diff.js";

const shown = (before: string, after: string) => diffLines(before, after).map(({ kind, text }) => `${{ same: " ", added: "+", removed: "-" }[kind]}${text}`);

describe("diffLines", () => {
  it("shows what was added, removed and kept", () => {
    expect(shown("a\nb\nc\nd", "a\nx\nc\nd\ne")).toEqual([" a", "-b", "+x", " c", " d", "+e"]);
    expect(shown("a", "a")).toEqual([" a"]);
    expect(shown("a\na", "a\na\na")).toEqual([" a", " a", "+a"]);
  });

  it("keeps every line of both, also when they are too long to compare", () => {
    const before = Array.from({ length: 2500 }, (_, index) => `old ${index}`).join("\n");
    const after = Array.from({ length: 2500 }, (_, index) => `new ${index}`).join("\n");
    const lines = diffLines(before, after);
    expect(lines.filter(({ kind }) => kind !== "added").map(({ text }) => text).join("\n")).toBe(before);
    expect(lines.filter(({ kind }) => kind !== "removed").map(({ text }) => text).join("\n")).toBe(after);
  });
});
