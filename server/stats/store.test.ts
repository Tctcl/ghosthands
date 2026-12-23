import { describe, expect, it } from "vitest";
import { buildPublicStats } from "./public.js";
import { metricValue, StatsStore, type UsageTotals } from "./store.js";
import { failingPhone, phone, report, runCode, TEST_NOW, timelineEvents } from "./test-support.js";

const FIVE_MINUTES = 5 * 60 * 1000;

function memoryStore(keepDays = 90, now = TEST_NOW): StatsStore {
  return new StatsStore({ path: ":memory:", keepDays, now: () => now });
}

/** Turns totals into plain sorted data so two totals can be compared exactly. */
function plain(value: unknown): unknown {
  if (value instanceof Map) {
    return [...value.entries()]
      .map(([key, inner]: [unknown, unknown]) => [String(key), plain(inner)])
      .filter(([, inner]) => !(Array.isArray(inner) && inner.length === 0))
      .toSorted((a, b) => String(a[0]).localeCompare(String(b[0])));
  }
  if (Array.isArray(value)) return value.map((item: unknown) => plain(item));
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).toSorted(([a], [b]) => a.localeCompare(b)).map(([key, inner]) => [key, plain(inner)]),
    );
  }
  return value;
}

function totalsOf(store: StatsStore, now = TEST_NOW): UsageTotals {
  return store.computeTotals(now);
}

describe("parts and totals", () => {
  it("counts a run sent in 12 parts exactly like the same run sent in one", () => {
    const run = runCode(1);
    const events = timelineEvents(1200, 0, 0);
    const phones = [phone(1), failingPhone(2, "Galaxy A54")];

    const oneStore = memoryStore();
    oneStore.acceptReport(report(run, 0, { final: true, timeline: events, phones }), TEST_NOW);

    const twelveStore = memoryStore();
    for (let part = 0; part < 12; part += 1) {
      const slice = events.slice(part * 100, (part + 1) * 100);
      twelveStore.acceptReport(
        report(run, part, { final: part === 11, timeline: slice, phones }),
        TEST_NOW + part * FIVE_MINUTES,
      );
    }

    const oneTotals = totalsOf(oneStore, TEST_NOW + 12 * FIVE_MINUTES);
    const twelveTotals = totalsOf(twelveStore, TEST_NOW + 12 * FIVE_MINUTES);
    expect(plain(twelveTotals)).toEqual(plain(oneTotals));
    expect(metricValue(twelveTotals, "runs_total")).toBe(1);
    expect(metricValue(twelveTotals, "timeline_events")).toBe(1200);
    expect(twelveStore.getEvents(run)).toHaveLength(1200);
    oneStore.close();
    twelveStore.close();
  });

  it("counts a repeated part once", () => {
    const store = memoryStore();
    const run = runCode(2);
    const same = report(run, 0, { timeline: timelineEvents(5, 0) });
    store.acceptReport(same, TEST_NOW);
    store.acceptReport(same, TEST_NOW);
    const totals = totalsOf(store);
    expect(metricValue(totals, "runs_total")).toBe(1);
    expect(metricValue(totals, "phone_model_reports", "Pixel 8")).toBe(1);
    expect(store.getEvents(run)).toHaveLength(5);
    store.close();
  });

  it("lets a late part with older state keep the newer state, but still stores its timeline", () => {
    const store = memoryStore();
    const run = runCode(3);
    store.acceptReport(
      report(run, 2, { phones: [phone(1, "Galaxy S23")], timeline: timelineEvents(10, 20, 20) }),
      TEST_NOW,
    );
    store.acceptReport(report(run, 1, { phones: [phone(1, "Pixel 8")], timeline: timelineEvents(10, 10, 10) }), TEST_NOW);
    const [stored] = store.loadRuns(TEST_NOW);
    expect(stored?.state.phones?.[0]?.model).toBe("Galaxy S23");
    expect(stored?.latestPart).toBe(2);
    expect(store.getEvents(run)).toHaveLength(20);
    store.close();
  });

  it("stores each timeline sequence number once", () => {
    const store = memoryStore();
    const run = runCode(4);
    store.acceptReport(report(run, 0, { timeline: timelineEvents(3, 0, 0) }), TEST_NOW);
    store.acceptReport(report(run, 1, { timeline: timelineEvents(3, 0, 500) }), TEST_NOW);
    const events = store.getEvents(run);
    expect(events).toHaveLength(3);
    expect(events.map((item) => item.t)).toEqual([0, 1, 2]);
    store.close();
  });

  it("drops events past 20000 for a run and marks the run as cut off", () => {
    const store = memoryStore();
    const run = runCode(5);
    for (let part = 0; part < 11; part += 1) {
      store.acceptReport(
        report(run, part, { timeline: timelineEvents(2000, part * 2000, part * 2000) }),
        TEST_NOW + part * FIVE_MINUTES,
      );
    }
    const [stored] = store.loadRuns(TEST_NOW);
    expect(stored?.cutOff).toBe(true);
    expect(store.getEvents(run)).toHaveLength(20000);
    expect(metricValue(totalsOf(store), "cut_off_runs")).toBe(1);
    store.close();
  });
});

describe("deletion", () => {
  it("removes the run, keeps it out when later parts arrive, and lowers the totals of unfrozen weeks", () => {
    const store = memoryStore();
    const kept = runCode(10);
    const deleted = runCode(11);
    store.acceptReport(report(kept, 0, { final: true }), TEST_NOW);
    store.acceptReport(report(deleted, 0, { timeline: timelineEvents(4, 0) }), TEST_NOW);
    expect(metricValue(totalsOf(store), "runs_total")).toBe(2);

    store.deleteRun(deleted, TEST_NOW);
    expect(store.getRun(deleted, TEST_NOW)).toBeUndefined();
    expect(store.getEvents(deleted)).toHaveLength(0);
    expect(metricValue(totalsOf(store), "runs_total")).toBe(1);

    const later = store.acceptReport(report(deleted, 1, { final: true }), TEST_NOW);
    expect(later).toEqual({ stored: false, reason: "deleted" });
    expect(store.getRun(deleted, TEST_NOW)).toBeUndefined();
    expect(metricValue(totalsOf(store), "runs_total")).toBe(1);
    store.close();
  });
});

describe("expiry", () => {
  it("keeps the totals of a week after its runs are deleted, and does not count a late part again", () => {
    const store = memoryStore(90);
    // KEEP_DAYS 90 from Wednesday 23 December 2026 cuts off Thursday 24 September 2026.
    // The first run is expired, the second is kept, and both are in the same week.
    const expiredRun = runCode(20);
    const keptRun = runCode(21);
    const expiredAt = Date.UTC(2026, 8, 23, 12);
    const keptAt = Date.UTC(2026, 8, 25, 12);
    store.acceptReport(report(expiredRun, 0, { final: true, timeline: timelineEvents(10, 0) }), expiredAt);
    store.acceptReport(report(keptRun, 0, { final: true, timeline: timelineEvents(5, 0) }), keptAt);
    const before = plain(totalsOf(store));

    store.expire(TEST_NOW);
    expect(store.getRun(expiredRun, TEST_NOW)).toBeUndefined();
    expect(store.getRun(keptRun, TEST_NOW)).toBeDefined();
    expect(plain(totalsOf(store))).toEqual(before);
    expect(metricValue(totalsOf(store), "runs_total")).toBe(2);
    expect(metricValue(totalsOf(store), "timeline_events")).toBe(15);

    expect(store.acceptReport(report(expiredRun, 1, { final: true }), TEST_NOW)).toEqual({
      stored: false,
      reason: "deleted",
    });
    expect(store.acceptReport(report(keptRun, 1, { final: true }), TEST_NOW)).toEqual({
      stored: false,
      reason: "frozen",
    });
    expect(plain(totalsOf(store))).toEqual(before);
    store.close();
  });

  it("keeps runs newer than KEEP_DAYS as they are", () => {
    const store = memoryStore(90);
    const run = runCode(30);
    store.acceptReport(report(run, 0, { final: true }), TEST_NOW);
    store.expire(TEST_NOW);
    expect(metricValue(totalsOf(store), "runs_total")).toBe(1);
    store.close();
  });
});

describe("public totals", () => {
  it("shows a phone model only after 10 reports, and counts the rest as other", () => {
    const store = memoryStore();
    for (let index = 0; index < 10; index += 1) {
      store.acceptReport(report(runCode(100 + index), 0, { phones: [phone(1, "Pixel 8")] }), TEST_NOW);
    }
    for (let index = 0; index < 9; index += 1) {
      store.acceptReport(report(runCode(200 + index), 0, { phones: [phone(1, "Rare Phone")] }), TEST_NOW);
    }
    const stats = buildPublicStats(totalsOf(store), TEST_NOW);
    expect(stats.phones_working.map((item) => item.model)).toEqual(["Pixel 8"]);
    expect(stats.phones_working[0]?.runs_working).toBe(10);
    expect(stats.other_phones).toBe(0);
    store.close();
  });
});
