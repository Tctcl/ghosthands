import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Reporter, TestModule, TestRunEndReason } from "vitest/node";
import { currentRunId, ensureRunId, takeEnabled, takeRoot } from "./env.ts";
import { folderNameFor, parseTakeFile, type TakeChecks } from "./schema.ts";
import { takeCommit, writeTakeJson } from "./take.ts";

export interface WriteChecksOptions {
  readonly root?: string;
  readonly runId?: string;
}

function writeChecksOnly(root: string, runId: string, checks: TakeChecks): string {
  const absoluteRoot = resolve(root);
  mkdirSync(absoluteRoot, { recursive: true });
  const now = new Date();
  const baseName = folderNameFor(now, "tests");
  let folder = "";
  for (let copy = 1; ; copy += 1) {
    const candidate = resolve(absoluteRoot, copy === 1 ? baseName : `${baseName}-${copy}`);
    try {
      mkdirSync(candidate);
      folder = candidate;
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
  writeFileSync(join(folder, ".take-run"), `${runId}\n`, "utf8");
  writeTakeJson(folder, {
    version: 1,
    title: "Test run",
    area: "tests",
    startedAt: now.toISOString(),
    commit: takeCommit(),
    run: runId,
    scenes: [],
    checks: { passed: checks.passed, failed: checks.failed },
  });
  return folder;
}

/**
 * Writes the test counts into every take made by this run. Without a take of this run,
 * it writes a take of its own with only the checks. Other runs have another run id, so
 * parallel runs never touch each other's folders.
 */
export function writeChecks(checks: TakeChecks, options: WriteChecksOptions = {}): string[] {
  const root = options.root ?? takeRoot();
  if (root === undefined) return [];
  const runId = options.runId ?? currentRunId() ?? ensureRunId();
  if (runId === undefined) return [];
  const updated: string[] = [];
  if (existsSync(root)) {
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const folder = resolve(root, entry.name);
      const marker = join(folder, ".take-run");
      const json = join(folder, "take.json");
      if (!existsSync(marker) || !existsSync(json)) continue;
      try {
        if (readFileSync(marker, "utf8").trim() !== runId) continue;
        const data = parseTakeFile(JSON.parse(readFileSync(json, "utf8")));
        writeTakeJson(folder, { ...data, checks: { passed: checks.passed, failed: checks.failed } });
        updated.push(folder);
      } catch (error) {
        console.warn(`take reporter: skipped ${entry.name}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
  if (updated.length === 0) updated.push(writeChecksOnly(root, runId, checks));
  return updated;
}

export default class TakeReporter implements Reporter {
  onTestRunEnd(testModules: ReadonlyArray<TestModule>, _unhandledErrors: ReadonlyArray<unknown>, _reason: TestRunEndReason): void {
    if (!takeEnabled()) return;
    let passed = 0;
    let failed = 0;
    for (const module of testModules) {
      for (const test of module.children.allTests()) {
        const state = test.result().state;
        if (state === "passed") passed += 1;
        else if (state === "failed") failed += 1;
      }
    }
    try {
      writeChecks({ passed, failed });
    } catch (error) {
      console.warn(`take reporter: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
