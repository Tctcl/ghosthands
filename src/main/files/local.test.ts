import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listLocalDir, localParent } from "./local.js";

describe("localParent", () => {
  it("returns the parent folder", () => {
    const dir = process.platform === "win32" ? "C:\\Users\\me\\docs" : "/home/me/docs";
    expect(localParent(dir)).toBe(dirname(dir));
  });
});

describe("listLocalDir", () => {
  let root: string;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "gh-files-"));
    mkdirSync(join(root, "sub"));
    writeFileSync(join(root, "b.txt"), "hello");
    writeFileSync(join(root, "a.txt"), "hi");
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("lists directories first, then files by name, with sizes", () => {
    const entries = listLocalDir(root);
    expect(entries.map((entry) => entry.name)).toEqual(["sub", "a.txt", "b.txt"]);
    expect(entries[0]?.kind).toBe("directory");
    expect(entries.find((entry) => entry.name === "b.txt")?.size).toBe(5);
  });

  it("rejects a relative path", () => {
    expect(() => listLocalDir("sub")).toThrow(/absolute/);
  });
});
