import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listLocalDir, resolveWithinRoot } from "./local.js";

describe("resolveWithinRoot", () => {
  const root = process.platform === "win32" ? "C:\\base" : "/base";

  it("keeps paths inside the root", () => {
    expect(resolveWithinRoot(root, root)).toBe(resolveWithinRoot(root, root));
    expect(() => resolveWithinRoot(root, join(root, "sub"))).not.toThrow();
  });

  it("rejects paths that escape the root", () => {
    expect(() => resolveWithinRoot(root, join(root, ".."))).toThrow(/outside/);
    expect(() => resolveWithinRoot(root, process.platform === "win32" ? "D:\\other" : "/other")).toThrow(/outside/);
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
    const entries = listLocalDir(root, root);
    expect(entries.map((entry) => entry.name)).toEqual(["sub", "a.txt", "b.txt"]);
    expect(entries[0]?.kind).toBe("directory");
    expect(entries.find((entry) => entry.name === "b.txt")?.size).toBe(5);
  });

  it("refuses to list outside the root", () => {
    expect(() => listLocalDir(root, join(root, "..", ".."))).toThrow(/outside/);
  });
});
