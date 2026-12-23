import { describe, expect, it } from "vitest";
import { nextSelection, nextSort, sortEntries } from "./fileSelection";

const order = ["a", "b", "c", "d"];

const entries = [
  { name: "photo.jpg", kind: "file" as const, size: 300 },
  { name: "notes.txt", kind: "file" as const, size: 50 },
  { name: "Music", kind: "directory" as const },
  { name: "Docs", kind: "directory" as const },
];

describe("nextSort", () => {
  it("toggles direction on the same key and resets to ascending on a new key", () => {
    expect(nextSort({ key: "name", dir: "asc" }, "name")).toEqual({ key: "name", dir: "desc" });
    expect(nextSort({ key: "name", dir: "desc" }, "name")).toEqual({ key: "name", dir: "asc" });
    expect(nextSort({ key: "name", dir: "desc" }, "size")).toEqual({ key: "size", dir: "asc" });
  });
});

describe("sortEntries", () => {
  it("keeps folders first, then sorts files by the key", () => {
    const byName = sortEntries(entries, { key: "name", dir: "asc" }).map((entry) => entry.name);
    expect(byName).toEqual(["Docs", "Music", "notes.txt", "photo.jpg"]);
  });

  it("sorts by size, folders still first", () => {
    const bySize = sortEntries(entries, { key: "size", dir: "desc" }).map((entry) => entry.name);
    expect(bySize).toEqual(["Music", "Docs", "photo.jpg", "notes.txt"]);
  });

  it("reverses within the file group but never moves folders below files", () => {
    const desc = sortEntries(entries, { key: "name", dir: "desc" }).map((entry) => entry.name);
    expect(desc).toEqual(["Music", "Docs", "photo.jpg", "notes.txt"]);
  });
});

describe("nextSelection", () => {
  it("a plain click selects just that row and sets the anchor", () => {
    const result = nextSelection(order, new Set(["a", "b"]), "a", "c", { ctrl: false, shift: false });
    expect([...result.paths]).toEqual(["c"]);
    expect(result.anchor).toBe("c");
  });

  it("Ctrl+click toggles a row and keeps the rest", () => {
    const added = nextSelection(order, new Set(["a"]), "a", "c", { ctrl: true, shift: false });
    expect([...added.paths].toSorted()).toEqual(["a", "c"]);
    const removed = nextSelection(order, new Set(["a", "c"]), "c", "a", { ctrl: true, shift: false });
    expect([...removed.paths]).toEqual(["c"]);
    expect(removed.anchor).toBe("a");
  });

  it("Shift+click selects the range from the anchor, either direction", () => {
    const down = nextSelection(order, new Set(["b"]), "b", "d", { ctrl: false, shift: true });
    expect([...down.paths]).toEqual(["b", "c", "d"]);
    expect(down.anchor).toBe("b");
    const up = nextSelection(order, new Set(["c"]), "c", "a", { ctrl: false, shift: true });
    expect([...up.paths]).toEqual(["a", "b", "c"]);
  });

  it("Shift with no anchor falls back to a plain select", () => {
    const result = nextSelection(order, new Set(), undefined, "b", { ctrl: false, shift: true });
    expect([...result.paths]).toEqual(["b"]);
    expect(result.anchor).toBe("b");
  });
});
