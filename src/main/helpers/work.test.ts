import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdapterReading } from "../../shared/adapters/state.js";
import { watched, WorkLog } from "./work.js";

const reading: AdapterReading = { package: "com.example", screen: "x", stop: false, values: {}, actions: [], changes: [] };

describe("a helper's work", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("measures workers and tells about it at most every 120 ms", async () => {
    let time = 0;
    const changed = vi.fn<() => void>();
    const log = new WorkLog(() => time, changed);
    for (const ms of [10, 20]) await log.measure("screen", async () => void (time += ms));
    await expect(log.measure("screen", () => Promise.reject(new Error("no")))).rejects.toThrow("no");
    log.done("rules", 3);
    vi.advanceTimersByTime(200);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(log.state()).toMatchObject({
      workers: [
        { name: "screen", runs: 3, busy: false, averageMs: 10 },
        { name: "rules", runs: 1, lastMs: 3 },
      ],
      jobs: [{ ms: 10 }, { ms: 20 }, { ms: 0 }, { worker: "rules" }],
    });
  });

  it("compares answers with one screenshot per step", async () => {
    const log = new WorkLog(() => 0, () => undefined);
    const helper = {
      read: async () => reading,
      wait: async () => ({ met: true, waitedMs: 0, state: reading }),
      play: async () => ({ moves: [{ do: "a", ok: true, changed: [] }, { do: "b", ok: true, changed: [] }], state: reading }),
    };
    const counted = watched(helper, log, () => 0, () => ({ width: 750, height: 1000 }));
    await counted.read(() => undefined);
    expect(log.state()).toMatchObject({ steps: 1, savedTokens: 1000 - Math.ceil(JSON.stringify(reading).length / 4) });
    await counted.wait("x", 1, () => undefined);
    expect(log.state().steps).toBe(2);
  });
});
