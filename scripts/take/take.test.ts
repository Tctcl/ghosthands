import { execFile, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { safeFileName, safeFolderArea, scrubText, takeSchema } from "./schema.ts";
import { startTake, writeTakeJson } from "./take.ts";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9]);

const originalTake = process.env["GHOSTHANDS_TAKE"];
const originalRun = process.env["GHOSTHANDS_TAKE_RUN"];
const tempFolders: string[] = [];

function tempDir(prefix = "ghosthands-take-test-"): string {
  const folder = mkdtempSync(join(tmpdir(), prefix));
  tempFolders.push(folder);
  return folder;
}

function setEnv(root: string | undefined, runId: string | undefined = undefined): void {
  if (root === undefined) delete process.env["GHOSTHANDS_TAKE"];
  else process.env["GHOSTHANDS_TAKE"] = root;
  if (runId === undefined) delete process.env["GHOSTHANDS_TAKE_RUN"];
  else process.env["GHOSTHANDS_TAKE_RUN"] = runId;
}

function restoreEnv(): void {
  if (originalTake === undefined) delete process.env["GHOSTHANDS_TAKE"];
  else process.env["GHOSTHANDS_TAKE"] = originalTake;
  if (originalRun === undefined) delete process.env["GHOSTHANDS_TAKE_RUN"];
  else process.env["GHOSTHANDS_TAKE_RUN"] = originalRun;
}

afterEach(() => {
  restoreEnv();
  for (const folder of tempFolders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function takeJson(folder: string): unknown {
  return JSON.parse(readFileSync(join(folder, "take.json"), "utf8"));
}

function runTakeProcess(code: string, env: Readonly<Record<string, string>>): Promise<{ readonly code: number | null; readonly stderr: string }> {
  return new Promise((resolveRun) => {
    execFile(
      process.execPath,
      ["--input-type=module", "-e", code],
      { cwd: REPO_ROOT, env: { ...process.env, ...env }, timeout: 20_000, windowsHide: true },
      (error, _stdout, stderr) => {
        const status = typeof error?.code === "number" ? error.code : error === null ? 0 : 1;
        resolveRun({ code: status, stderr: String(stderr) });
      },
    );
  });
}

const TAKE_URL = JSON.stringify(pathToFileURL(join(REPO_ROOT, "scripts/take/take.ts")).href);

describe("a take without GHOSTHANDS_TAKE", () => {
  it("does nothing and writes nothing", () => {
    const root = tempDir();
    setEnv(undefined);
    const take = startTake({ title: "Nothing", area: "tests" });
    expect(take.folder).toBeUndefined();
    const scene = take.scene("one", "A scene");
    scene.picture(JPEG);
    scene.clip(undefined);
    scene.compare(JPEG, JPEG);
    scene.number("Calls", 3, 1, "calls");
    scene.fail();
    take.picture(scene, JPEG);
    take.clip(scene, undefined);
    take.compare(JPEG, JPEG, { before: { label: "Before" } });
    take.number("Calls", 3, 1, "calls");
    take.checks(1, 0);
    expect(take.finish()).toBeUndefined();
    expect(readdirSync(root)).toEqual([]);
  });
});

describe("take schema", () => {
  const valid = {
    version: 1,
    title: "Phone cameras as real cameras",
    area: "camera",
    startedAt: "2026-12-30T15:19:00.000Z",
    commit: "d01c31c",
    run: "2026-12-30-1519-m3k8a1",
    device: "Pixel 7 Pro",
    scenes: [
      {
        id: "tele-manual",
        caption: "Manual ISO on the tele lens",
        detail: "It was ignored before",
        kind: "clip",
        media: [
          {
            file: "tele.mp4",
            label: "ISO 1142",
            seconds: 4.2,
            turn: 90,
            crop: [0, 0.2, 1, 0.8],
            idle: [[1.2, 3.0]],
          },
        ],
        ok: true,
      },
      {
        id: "numbers",
        caption: "Frames a second",
        kind: "number",
        media: [],
        values: [{ label: "Frames a second", before: 30, after: 60, unit: "fps" }],
        ok: true,
      },
    ],
    checks: { passed: 2907, failed: 0 },
  };

  it("accepts the contract example", () => {
    expect(takeSchema.parse(valid)).toMatchObject({ title: valid.title, checks: valid.checks });
  });

  it("rejects a compare with not exactly two media", () => {
    const one = { ...valid, scenes: [{ ...valid.scenes[0], kind: "compare", media: [valid.scenes[0]?.media[0]] }] };
    expect(takeSchema.safeParse(one).success).toBe(false);
    const three = { ...valid, scenes: [{ ...valid.scenes[0], kind: "compare", media: Array.from({ length: 3 }, () => valid.scenes[0]?.media[0]) }] };
    expect(takeSchema.safeParse(three).success).toBe(false);
    const two = { ...valid, scenes: [{ ...valid.scenes[0], kind: "compare", media: [valid.scenes[0]?.media[0], { ...valid.scenes[0]?.media[0], file: "after.mp4" }] }] };
    expect(takeSchema.safeParse(two).success).toBe(true);
  });

  it("rejects files outside the folder and broken crops, values and idle", () => {
    const base = valid.scenes[0];
    const withMedia = (media: unknown) => ({ ...valid, scenes: [{ ...base, media: [media] }] });
    const media = { file: "a.mp4", seconds: 1 };
    expect(takeSchema.safeParse(withMedia({ ...media, file: "../a.mp4" })).success).toBe(false);
    expect(takeSchema.safeParse(withMedia({ ...media, file: "dir/a.mp4" })).success).toBe(false);
    expect(takeSchema.safeParse(withMedia({ ...media, file: "dir\\a.mp4" })).success).toBe(false);
    expect(takeSchema.safeParse(withMedia({ ...media, crop: [0.5, 0, 0.6, 1] })).success).toBe(false);
    expect(takeSchema.safeParse(withMedia({ ...media, crop: [0, 0, 0, 1] })).success).toBe(false);
    expect(takeSchema.safeParse(withMedia({ ...media, idle: [[2, 1]] })).success).toBe(false);
    expect(takeSchema.safeParse(withMedia({ ...media, seconds: -1 })).success).toBe(false);
    expect(takeSchema.safeParse({ ...valid, version: 2 }).success).toBe(false);
    expect(takeSchema.safeParse({ ...valid, commit: "" }).success).toBe(false);
    expect(takeSchema.safeParse({ ...valid, run: "" }).success).toBe(false);
    expect(takeSchema.safeParse({ ...valid, run: undefined }).success).toBe(true);
    expect(takeSchema.safeParse({ ...valid, startedAt: "yesterday" }).success).toBe(false);
    expect(takeSchema.safeParse({ ...valid, checks: { passed: -1, failed: 0 } }).success).toBe(false);
  });

  it("rejects number scenes without values and values on other scenes", () => {
    const number = valid.scenes[1];
    expect(takeSchema.safeParse({ ...valid, scenes: [{ ...number, values: undefined }] }).success).toBe(false);
    expect(takeSchema.safeParse({ ...valid, scenes: [{ ...valid.scenes[0], values: [{ label: "x", before: 1, after: 2, unit: "x" }] }] }).success).toBe(false);
    expect(takeSchema.safeParse({ ...valid, scenes: [valid.scenes[0], valid.scenes[1]] }).success).toBe(true);
  });

  it("rejects a picture scene with more than six media", () => {
    const media = Array.from({ length: 7 }, (_, index) => ({ file: `a${index}.jpg`, seconds: 0 }));
    expect(takeSchema.safeParse({ ...valid, scenes: [{ ...valid.scenes[0], kind: "pictures", media }] }).success).toBe(false);
  });

  it("writeTakeJson refuses invalid data", () => {
    const folder = tempDir();
    expect(() => writeTakeJson(folder, { ...valid, version: 2 } as never)).toThrow(/Invalid|expected|version/i);
  });
});

describe("safe names and metadata", () => {
  it("turns paths and odd names into plain media names", () => {
    expect(safeFileName("../C:\\Users\\Ada\\my photo.PNG", "picture", "jpg")).toBe("my-photo.png");
    expect(safeFileName("con.mp4", "clip", "mp4")).toBe("clip.mp4");
    expect(safeFileName("...", "picture", "jpg")).toBe("picture.jpg");
    expect(safeFileName("no extension", "clip", "mp4")).toBe("no-extension.mp4");
    expect(safeFolderArea("../Browser: evil")).toBe("browser-evil");
  });

  it("keeps paths, addresses and the user name out of metadata", () => {
    const text = scrubText("C:\\Users\\Ada\\secret.mp4 on 192.168.1.20");
    expect(text).toContain("<path>");
    expect(text).toContain("<address>");
    expect(text).not.toContain("Ada");
    expect(text).not.toContain("192.168.1.20");
  });

  it("copies a picture inside the take folder and never outside it", () => {
    const root = tempDir();
    const sourceFolder = tempDir();
    const source = join(sourceFolder, "my photo.png");
    writeFileSync(source, JPEG);
    setEnv(root, "run-safe");
    const take = startTake({ title: "Safe names", area: "../Browser: evil", device: "Pixel 7 Pro" });
    if (take.folder === undefined) throw new Error("No folder.");
    expect(take.folder.startsWith(root)).toBe(true);
    expect(take.folder).toContain("browser-evil");
    const scene = take.scene("pics", "A picture");
    scene.picture(source, { label: "One" });
    scene.picture(source, { label: "Two" });
    take.finish();
    const json = takeSchema.parse(takeJson(take.folder));
    expect(json.area).toBe("browser-evil");
    expect(json.scenes[0]?.media.map((media) => media.file)).toEqual(["my-photo.png", "my-photo-2.png"]);
    for (const media of json.scenes[0]?.media ?? []) {
      expect(media.file).not.toMatch(/[\\/]/);
      expect(existsSync(join(take.folder, media.file))).toBe(true);
    }
    const text = readFileSync(join(take.folder, "take.json"), "utf8");
    expect(text).not.toContain(root);
    expect(text).not.toContain(sourceFolder);
    expect(text).not.toContain("Ada");
    expect(text).not.toContain("\\\\");
    expect(readdirSync(root)).toEqual([take.folder.slice(root.length + 1)]);
  });
});

describe("recording takes", () => {
  it("writes take.json after every scene and keeps the commit from git", () => {
    const root = tempDir();
    setEnv(root, "run-one");
    const take = startTake({ title: "Form filling", area: "browser", device: "Pixel 7 Pro" });
    if (take.folder === undefined) throw new Error("No folder.");
    const first = takeJson(take.folder) as { readonly scenes: unknown[]; readonly commit: string; readonly run?: string };
    expect(first.scenes).toEqual([]);
    expect(first.commit).toMatch(/^[0-9a-f]{4,}$/);
    expect(first.run).toBe("run-one");
    expect(readFileSync(join(take.folder, ".take-run"), "utf8").trim()).toBe(first.run);
    const scene = take.scene("form", "Fill a form in one call");
    expect((takeJson(take.folder) as { readonly scenes: unknown[] }).scenes).toHaveLength(1);
    scene.picture(JPEG, { label: "Form" });
    const parsed = takeSchema.parse(takeJson(take.folder));
    expect(parsed.scenes[0]).toMatchObject({ id: "form", kind: "pictures", ok: true });
    expect(parsed.scenes[0]?.media[0]).toMatchObject({ label: "Form", seconds: 0 });
    take.checks(3, 1);
    take.finish();
    expect(takeSchema.parse(takeJson(take.folder)).checks).toEqual({ passed: 3, failed: 1 });
  });

  it("builds compare, number and failed scenes in order", () => {
    const root = tempDir();
    setEnv(root, "run-shapes");
    const take = startTake({ title: "Shapes", area: "tests" });
    if (take.folder === undefined) throw new Error("No folder.");
    const compare = take.scene("before-after", "Before and after", { kind: "compare" });
    compare.compare(JPEG, JPEG, { before: { label: "Before" }, after: { label: "After" } });
    const numbers = take.scene("speed", "Speed", { detail: "Fewer calls", kind: "number" });
    numbers.number("Calls", 5, 3, "calls");
    const failed = take.scene("broken", "A real failure");
    failed.fail();
    take.finish();
    const json = takeSchema.parse(takeJson(take.folder));
    expect(json.scenes.map((scene) => scene.kind)).toEqual(["compare", "number", "pictures"]);
    expect(json.scenes[0]?.media.map((media) => media.label)).toEqual(["Before", "After"]);
    expect(json.scenes[1]?.values).toEqual([{ label: "Calls", before: 5, after: 3, unit: "calls" }]);
    expect(json.scenes[2]?.ok).toBe(false);
  });

  it("skips a missing media file with a line in the log and still writes a valid take", () => {
    const root = tempDir();
    setEnv(root, "run-missing");
    const take = startTake({ title: "Missing", area: "tests" });
    if (take.folder === undefined) throw new Error("No folder.");
    const scene = take.scene("one", "Missing picture");
    scene.picture(join(root, "nope.jpg"));
    take.finish();
    const json = takeSchema.parse(takeJson(take.folder));
    expect(json.scenes[0]?.media).toEqual([]);
  });

  it("leaves a valid take when the test process crashes without finish()", async () => {
    const root = tempDir();
    const code = `
      const { startTake } = await import(${TAKE_URL});
      const take = startTake({ title: "Crash test", area: "crash" });
      const scene = take.scene("one", "Before the crash");
      scene.picture(Buffer.from([0xff, 0xd8, 0xff, 0xd9]), { label: "Still" });
      process.exit(3);
    `;
    const result = spawnSync(process.execPath, ["--input-type=module", "-e", code], {
      cwd: REPO_ROOT,
      env: { ...process.env, GHOSTHANDS_TAKE: root, GHOSTHANDS_TAKE_RUN: "run-crash" },
      encoding: "utf8",
      timeout: 20_000,
    });
    expect(result.status).toBe(3);
    const folders = readdirSync(root);
    expect(folders).toHaveLength(1);
    const folder = join(root, folders[0] ?? "");
    const json = takeSchema.parse(takeJson(folder));
    expect(json.title).toBe("Crash test");
    expect(json.scenes).toHaveLength(1);
    expect(json.scenes[0]?.media).toHaveLength(1);
    expect(existsSync(join(folder, json.scenes[0]?.media[0]?.file ?? "missing"))).toBe(true);
  });

  it("gives parallel runs separate folders and separate take.json files", async () => {
    const root = tempDir();
    const code = (title: string) => `
      const { startTake } = await import(${TAKE_URL});
      const take = startTake({ title: ${JSON.stringify(title)}, area: "parallel" });
      const scene = take.scene("one", "Parallel work");
      scene.picture(Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
      take.checks(1, 0);
      take.finish();
    `;
    const [first, second] = await Promise.all([
      runTakeProcess(code("First run"), { GHOSTHANDS_TAKE: root, GHOSTHANDS_TAKE_RUN: "run-a" }),
      runTakeProcess(code("Second run"), { GHOSTHANDS_TAKE: root, GHOSTHANDS_TAKE_RUN: "run-b" }),
    ]);
    expect(first.code).toBe(0);
    expect(second.code).toBe(0);
    const folders = readdirSync(root).map((name) => join(root, name));
    expect(folders).toHaveLength(2);
    const titles = folders.map((folder) => takeSchema.parse(takeJson(folder)).title).toSorted();
    expect(titles).toEqual(["First run", "Second run"]);
  });
});
