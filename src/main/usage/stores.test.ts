import { describe, expect, it } from "vitest";
import { DEFAULT_USAGE_SETTINGS, parseUsageReport, switchesForLevel, type UsageReport } from "../../shared/usage/index.js";
import { PendingReports, MAX_PENDING_REPORTS } from "./pending.js";
import { RUN_CODE_KEEP_MS, RunCodeStore } from "./run-codes.js";
import { UsageSettingsStore } from "./settings-store.js";
import { memoryFile, runCode, START_MS } from "./test-support.js";

const DAY = 24 * 60 * 60 * 1000;

describe("UsageSettingsStore", () => {
  it("gives the defaults for a missing or invalid file", () => {
    expect(new UsageSettingsStore(memoryFile()).load()).toEqual(DEFAULT_USAGE_SETTINGS);
    expect(new UsageSettingsStore(memoryFile("not json")).load()).toEqual(DEFAULT_USAGE_SETTINGS);
    expect(new UsageSettingsStore(memoryFile(JSON.stringify({ answered: true, extra: 1 }))).load()).toEqual(DEFAULT_USAGE_SETTINGS);
  });

  it("loads and saves a valid answer", () => {
    const file = memoryFile();
    const store = new UsageSettingsStore(file);
    const settings = { answered: true, categories: switchesForLevel("basics"), interval: "hourly" as const };
    store.save(settings);
    expect(new UsageSettingsStore(file).load()).toEqual(settings);
  });
});

describe("RunCodeStore", () => {
  it("keeps codes for 90 days, then forgets them", () => {
    const file = memoryFile();
    const store = new RunCodeStore(file);
    store.add(runCode(1), START_MS);
    store.add(runCode(2), START_MS + DAY);
    expect(store.list(START_MS + RUN_CODE_KEEP_MS - 1)).toEqual([runCode(1), runCode(2)]);
    expect(store.list(START_MS + RUN_CODE_KEEP_MS + DAY / 2)).toEqual([runCode(2)]);
  });

  it("forgets one code and removes the file when none are left", () => {
    const file = memoryFile();
    const store = new RunCodeStore(file);
    store.add(runCode(1), START_MS);
    store.forget(runCode(1), START_MS);
    expect(store.list(START_MS)).toEqual([]);
    expect(file.current).toBeUndefined();
  });

  it("ignores entries that are not run codes", () => {
    const file = memoryFile(JSON.stringify([{ run: "not-a-code", date: new Date(START_MS).toISOString() }]));
    expect(new RunCodeStore(file).list(START_MS)).toEqual([]);
  });
});

describe("PendingReports", () => {
  function report(part: number): UsageReport {
    const parsed = parseUsageReport({ format: 1, run: runCode(1), part, final: false, late: false });
    if (!parsed.ok) throw new Error(parsed.error);
    return parsed.report;
  }

  it("keeps the newest ten reports", () => {
    const file = memoryFile();
    const pending = new PendingReports(file);
    pending.save(Array.from({ length: MAX_PENDING_REPORTS + 3 }, (_, index) => report(index)));
    expect(pending.load().map((item) => item.part)).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });

  it("skips invalid entries and removes the file when empty", () => {
    const file = memoryFile(JSON.stringify([{ nope: true }, report(4)]));
    expect(new PendingReports(file).load().map((item) => item.part)).toEqual([4]);
    new PendingReports(file).save([]);
    expect(file.current).toBeUndefined();
  });
});
