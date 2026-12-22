import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { actionLogInfo, clearActionLog } from "./action-log.js";

const dirs: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "ghosthands-log-test-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("action log file", () => {
  it("reports a missing log and clears it safely", () => {
    const path = join(tempDir(), "logs", "actions.jsonl");
    expect(actionLogInfo(path)).toEqual({ path, exists: false, sizeBytes: 0 });
    expect(() => clearActionLog(path)).not.toThrow();
  });

  it("reports its size and deletes the file when cleared", () => {
    const path = join(tempDir(), "actions.jsonl");
    writeFileSync(path, '{"tool":"tap"}\n', "utf8");
    expect(actionLogInfo(path)).toEqual({ path, exists: true, sizeBytes: 15 });
    clearActionLog(path);
    expect(actionLogInfo(path)).toEqual({ path, exists: false, sizeBytes: 0 });
  });
});
