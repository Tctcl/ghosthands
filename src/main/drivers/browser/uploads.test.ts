import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { uploadPaths } from "./uploads.js";

const folder = mkdtempSync(join(tmpdir(), "ghosthands-uploads-"));
const data = join(folder, "data");
beforeAll(() => {
  mkdirSync(data);
  writeFileSync(join(data, "token"), "secret");
  writeFileSync(join(folder, "photo.png"), "x");
  symlinkSync(data, join(folder, "holiday"), "junction");
});
afterAll(() => rmSync(folder, { recursive: true, force: true }));

it("gives back the real path of a file", () => {
  expect(uploadPaths([join(folder, "data", "..", "photo.png")], data)).toEqual([expect.stringMatching(/photo\.png$/)]);
});

it("refuses what isn't a file with a full path", () => {
  for (const path of ["photo.png", "..\\photo.png"]) expect(() => uploadPaths([path], data)).toThrow("full path");
  for (const path of [folder, join(folder, "none")]) expect(() => uploadPaths([path], data)).toThrow("no file");
});

it("never gives away keys or what Ghosthands stores, also through a link", () => {
  expect(() => uploadPaths([join(data, "token")], data)).toThrow("can't be sent");
  expect(() => uploadPaths([join(folder, "holiday", "token")], data)).toThrow("can't be sent");
  expect(() => uploadPaths([join(folder, "photo.png"), join(data, "token")], data)).toThrow("can't be sent");
  // Whether there is a file or not, nothing below it is given away.
  expect(() => uploadPaths([join(homedir(), ".ssh", "none")], data)).toThrow(/no file|can't be sent/);
});
