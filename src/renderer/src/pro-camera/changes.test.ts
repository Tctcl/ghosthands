import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProChange } from "../../../shared/pro-camera.js";
import { CHANGE_INTERVAL_MS, createChangeQueue, mergeChanges } from "./changes";

afterEach(() => {
  vi.useRealTimers();
});

describe("change queue", () => {
  it("merges changes to different settings and lets the newest value win", () => {
    expect(mergeChanges({ iso: 100, zoom: 2 }, { zoom: 3, ev: 0.5 })).toEqual({ iso: 100, zoom: 3, ev: 0.5 });
    expect(mergeChanges(undefined, { iso: 400 })).toEqual({ iso: 400 });
  });

  it("sends at most about ten changes a second and always sends the last one", async () => {
    vi.useFakeTimers();
    const sent: { at: number; change: ProChange }[] = [];
    const start = Date.now();
    const queue = createChangeQueue(async (change) => {
      sent.push({ at: Date.now() - start, change });
    });
    for (let index = 1; index <= 40; index += 1) {
      queue.push({ iso: index * 100, zoom: 1 + index / 100 });
      await vi.advanceTimersByTimeAsync(25);
    }
    await vi.advanceTimersByTimeAsync(300);
    const inFirstSecond = sent.filter((entry) => entry.at < 1_000);
    expect(inFirstSecond.length).toBeLessThanOrEqual(10);
    expect(CHANGE_INTERVAL_MS).toBe(100);
    expect(sent[sent.length - 1]?.change).toEqual({ iso: 4_000, zoom: 1.4 });
    const listed = sent.map((entry) => entry.change.iso);
    expect(listed.toSorted((left, right) => Number(left) - Number(right))).toEqual(listed);
  });

  it("waits for the answer before sending the next change", async () => {
    vi.useFakeTimers();
    const sent: ProChange[] = [];
    const resolves: (() => void)[] = [];
    const queue = createChangeQueue((change) => {
      sent.push(change);
      return new Promise<void>((resolve) => resolves.push(resolve));
    });
    queue.push({ iso: 100 });
    queue.push({ iso: 200 });
    queue.push({ iso: 300 });
    expect(sent).toEqual([{ iso: 100 }]);
    resolves[0]?.();
    await vi.advanceTimersByTimeAsync(CHANGE_INTERVAL_MS);
    expect(sent).toEqual([{ iso: 100 }, { iso: 300 }]);
    resolves[1]?.();
  });

  it("sends the waiting change right away on flush", async () => {
    vi.useFakeTimers();
    const sent: ProChange[] = [];
    const queue = createChangeQueue(async (change) => {
      sent.push(change);
    });
    queue.push({ iso: 100 });
    await vi.advanceTimersByTimeAsync(0);
    queue.push({ iso: 200 });
    const flushed = queue.flush();
    await flushed;
    expect(sent).toEqual([{ iso: 100 }, { iso: 200 }]);
  });

  it("drops waiting changes when disposed", async () => {
    vi.useFakeTimers();
    const sent: ProChange[] = [];
    const queue = createChangeQueue(async (change) => {
      sent.push(change);
    });
    queue.push({ iso: 100 });
    await vi.advanceTimersByTimeAsync(0);
    queue.push({ iso: 200 });
    queue.dispose();
    await vi.advanceTimersByTimeAsync(500);
    expect(sent).toEqual([{ iso: 100 }]);
    expect(queue.pending()).toBeUndefined();
  });
});
