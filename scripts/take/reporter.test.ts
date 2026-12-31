import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestModule } from "vitest/node";
import { afterEach, describe, expect, it } from "vitest";
import TakeReporter, { writeChecks } from "./reporter.ts";
import { takeSchema } from "./schema.ts";
import { startTake } from "./take.ts";

const originalTake = process.env["GHOSTHANDS_TAKE"];
const originalRun = process.env["GHOSTHANDS_TAKE_RUN"];
const tempFolders: string[] = [];
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);

function tempDir(): string {
  const folder = mkdtempSync(join(tmpdir(), "ghosthands-reporter-test-"));
  tempFolders.push(folder);
  return folder;
}

function setEnv(root: string | undefined, runId: string | undefined): void {
  if (root === undefined) delete process.env["GHOSTHANDS_TAKE"];
  else process.env["GHOSTHANDS_TAKE"] = root;
  if (runId === undefined) delete process.env["GHOSTHANDS_TAKE_RUN"];
  else process.env["GHOSTHANDS_TAKE_RUN"] = runId;
}

afterEach(() => {
  if (originalTake === undefined) delete process.env["GHOSTHANDS_TAKE"];
  else process.env["GHOSTHANDS_TAKE"] = originalTake;
  if (originalRun === undefined) delete process.env["GHOSTHANDS_TAKE_RUN"];
  else process.env["GHOSTHANDS_TAKE_RUN"] = originalRun;
  for (const folder of tempFolders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function readTake(folder: string) {
  return takeSchema.parse(JSON.parse(readFileSync(join(folder, "take.json"), "utf8")));
}

function addTake(root: string, runId: string, title: string): string {
  setEnv(root, runId);
  const take = startTake({ title, area: "browser" });
  if (take.folder === undefined) throw new Error("No take folder.");
  const scene = take.scene("one", "One scene");
  scene.picture(JPEG);
  take.finish();
  return take.folder;
}

function fakeModule(states: readonly string[]): TestModule {
  return {
    children: {
      allTests: () =>
        states.map((state) => ({
          result: () => ({ state }),
        })),
    },
  } as unknown as TestModule;
}

describe("the take reporter", () => {
  it("does nothing when GHOSTHANDS_TAKE is not set", () => {
    setEnv(undefined, undefined);
    expect(writeChecks({ passed: 1, failed: 0 })).toEqual([]);
    const reporter = new TakeReporter();
    expect(() => reporter.onTestRunEnd([fakeModule(["passed"])], [], "passed")).not.toThrow();
    expect(originalTake === undefined || existsSync(originalTake)).toBe(true);
  });

  it("puts the counts into every take of its own run, and leaves other runs alone", () => {
    const root = tempDir();
    const first = addTake(root, "run-a", "First browser take");
    const second = addTake(root, "run-a", "Second browser take");
    const other = addTake(root, "run-b", "Other run");
    const updated = writeChecks({ passed: 5, failed: 1 }, { root, runId: "run-a" });
    expect(updated.toSorted()).toEqual([first, second].toSorted());
    expect(readTake(first).checks).toEqual({ passed: 5, failed: 1 });
    expect(readTake(second).checks).toEqual({ passed: 5, failed: 1 });
    expect(readTake(first).run).toBe("run-a");
    expect(readTake(second).run).toBe("run-a");
    expect(readTake(other).checks).toBeUndefined();
    expect(readTake(first).title).toBe("First browser take");
    expect(readTake(second).title).toBe("Second browser take");
  });

  it("writes a take with only the checks when the run made none, and updates it next time", () => {
    const root = tempDir();
    const created = writeChecks({ passed: 0, failed: 2 }, { root, runId: "run-only-checks" });
    expect(created).toHaveLength(1);
    const folder = created[0] ?? "";
    expect(folder).toContain("tests");
    const json = readTake(folder);
    expect(json).toMatchObject({ title: "Test run", area: "tests", run: "run-only-checks", scenes: [], checks: { passed: 0, failed: 2 } });
    expect(readFileSync(join(folder, ".take-run"), "utf8").trim()).toBe("run-only-checks");
    const again = writeChecks({ passed: 4, failed: 0 }, { root, runId: "run-only-checks" });
    expect(again).toEqual([folder]);
    expect(readTake(folder).checks).toEqual({ passed: 4, failed: 0 });
    expect(readdirSync(root)).toHaveLength(1);
  });

  it("counts passed and failed test cases in a real reporter call", () => {
    const root = tempDir();
    setEnv(root, "run-counts");
    const reporter = new TakeReporter();
    reporter.onTestRunEnd([fakeModule(["passed", "passed", "failed", "skipped", "passed"])], [], "failed");
    const folders = readdirSync(root);
    expect(folders).toHaveLength(1);
    const json = readTake(join(root, folders[0] ?? ""));
    expect(json.checks).toEqual({ passed: 3, failed: 1 });
  });

  it("keeps working when another run's take.json is broken", () => {
    const root = tempDir();
    const broken = addTake(root, "run-broken", "Broken later");
    const mine = addTake(root, "run-fine", "Fine");
    writeFileSync(join(broken, "take.json"), "{not json");
    const updated = writeChecks({ passed: 2, failed: 0 }, { root, runId: "run-broken" });
    expect(updated).toHaveLength(1);
    expect(readTake(mine).checks).toBeUndefined();
  });
});
