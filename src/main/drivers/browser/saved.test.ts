import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { SavedSessions } from "./saved.js";

let folder = "";
beforeEach(() => void (folder = mkdtempSync(join(tmpdir(), "ghosthands-saved-"))));
afterEach(() => rmSync(folder, { recursive: true, force: true }));

it("lists saved sessions and deletes only the one that was named", async () => {
  const saved = new SavedSessions(folder);
  for (const name of ["work", "shop"]) mkdirSync(saved.profile(name));
  mkdirSync(join(folder, "something-else"));
  writeFileSync(join(folder, "session-file"), "");
  expect(saved.list()).toEqual(["shop", "work"]);
  await saved.remove("work");
  expect(saved.list()).toEqual(["shop"]);
  expect(existsSync(join(folder, "something-else"))).toBe(true);
});

it("takes no name that leaves its folder or means something else", async () => {
  const saved = new SavedSessions(folder);
  for (const name of ["", "..", "../x", "a/b", "a\\b", "Work", "a:b", "a@b", "-a", "a-", "x".repeat(31), "chrome", "fresh"]) {
    expect(() => saved.profile(name)).toThrow(/Use 1 to 30|reserved/);
    await expect(saved.remove(name)).rejects.toThrow(/Use 1 to 30|reserved/);
  }
  expect(new SavedSessions(join(folder, "none")).list()).toEqual([]);
});
