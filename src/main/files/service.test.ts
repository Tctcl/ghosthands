import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AdbRunner } from "../adb.js";
import { FilesService } from "./service.js";

const runAdb: AdbRunner = async () => Buffer.from("");
const service = new FilesService({
  runAdb,
  chooseFolder: async () => ({ ok: false, error: "not used", cancelled: true }),
});

describe("readLocalPreview", () => {
  let root: string;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "gh-preview-"));
    writeFileSync(join(root, "note.txt"), "hello preview");
    // A 1x1 PNG.
    writeFileSync(
      join(root, "pixel.png"),
      Buffer.from(
        "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da6360000002000154a24f9b0000000049454e44ae426082",
        "hex",
      ),
    );
    writeFileSync(join(root, "data.bin"), Buffer.from([0x00, 0x01, 0x02, 0x00]));
    mkdirSync(join(root, "sub"));
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("shows the start of a text file", () => {
    const result = service.readLocalPreview(join(root, "note.txt"));
    expect(result).toEqual({ kind: "text", text: "hello preview", truncated: false });
  });

  it("returns an image data URL", () => {
    const result = service.readLocalPreview(join(root, "pixel.png"));
    expect(result.kind).toBe("image");
    const dataUrl = result.kind === "image" ? result.dataUrl : "";
    expect(dataUrl.startsWith("data:image/png;base64,")).toBe(true);
  });

  it("treats a file with an unknown extension or a directory as nothing to preview", () => {
    expect(service.readLocalPreview(join(root, "data.bin"))).toEqual({ kind: "none" });
    expect(service.readLocalPreview(join(root, "sub"))).toEqual({ kind: "none" });
  });

  it("errors on a missing file", () => {
    const result = service.readLocalPreview(join(root, "gone.txt"));
    expect(result.kind).toBe("error");
  });
});
