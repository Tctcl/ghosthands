import { describe, expect, it } from "vitest";
import { SIGNATURE_LENGTH } from "../../shared/screen-signature.js";
import {
  SIGNATURE_CELL_THRESHOLD,
  SIGNATURE_CHANGE_SHARE,
  compareSignatures,
  waitForScreen,
} from "./screen-wait.js";

function frame(fill = 100): Uint8Array {
  return new Uint8Array(SIGNATURE_LENGTH).fill(fill);
}

function withCells(base: Uint8Array, count: number, delta: number, start = 0): Uint8Array {
  const next = base.slice();
  for (let index = start; index < start + count; index++) {
    const value = (next[index] ?? 0) + delta;
    next[index] = Math.max(0, Math.min(255, value));
  }
  return next;
}

interface Harness {
  readonly now: () => number;
  readonly sleep: (ms: number) => Promise<void>;
  readonly readSignature: () => Promise<Uint8Array>;
  readonly requests: () => number;
  readonly sleeps: () => readonly number[];
}

function harness(
  signatures: readonly Uint8Array[],
  options: {
    readonly startAt?: number;
    readonly onSleep?: (time: number) => void;
    readonly rejectRead?: (call: number) => Error | undefined;
  } = {},
): Harness {
  let time = options.startAt ?? 0;
  let index = 0;
  const sleeps: number[] = [];
  return {
    now: () => time,
    sleep: async (ms) => {
      sleeps.push(ms);
      time += ms;
      options.onSleep?.(time);
    },
    readSignature: async () => {
      index += 1;
      const error = options.rejectRead?.(index);
      if (error !== undefined) throw error;
      const next = signatures[Math.min(index - 1, signatures.length - 1)] ?? frame();
      return next.slice();
    },
    requests: () => index,
    sleeps: () => sleeps,
  };
}

describe("compareSignatures", () => {
  it("ignores pixel noise below the cell threshold and tiny differing shares", () => {
    const base = frame(100);
    expect(compareSignatures(base, withCells(base, SIGNATURE_LENGTH, SIGNATURE_CELL_THRESHOLD))).toEqual({
      difference: 0,
      changed: false,
    });

    // A blinking cursor or minute change touches only a few of the 2048 cells.
    const cursor = withCells(base, 3, 120, 100);
    const cursorDiff = compareSignatures(base, cursor);
    expect(cursorDiff.changed).toBe(false);
    expect(cursorDiff.difference).toBeCloseTo(3 / SIGNATURE_LENGTH, 6);
  });

  it("counts a change when enough cells differ past the threshold", () => {
    const base = frame(100);
    const belowShare = withCells(base, 20, 120);
    expect(compareSignatures(base, belowShare).changed).toBe(false);
    const atShare = withCells(base, 21, 120);
    const comparison = compareSignatures(base, atShare);
    expect(comparison.changed).toBe(true);
    expect(comparison.difference).toBeCloseTo(21 / SIGNATURE_LENGTH, 6);
    expect(comparison.difference >= SIGNATURE_CHANGE_SHARE).toBe(true);
  });

  it("rejects mismatched or empty signatures", () => {
    expect(() => compareSignatures(new Uint8Array(4), new Uint8Array(5))).toThrow(/different sizes/);
    expect(() => compareSignatures(new Uint8Array(0), new Uint8Array(0))).toThrow(/empty/);
  });
});

describe("waitForScreen", () => {
  it("returns as soon as the screen changes and never overlaps signature requests", async () => {
    const base = frame(100);
    const changed = withCells(base, 100, 80);
    let pending = 0;
    const fixture = harness([base, changed]);
    const result = await waitForScreen({
      kind: "change",
      timeoutMs: 5_000,
      now: fixture.now,
      sleep: fixture.sleep,
      assertAvailable: () => undefined,
      readSignature: async () => {
        pending += 1;
        expect(pending).toBe(1);
        await Promise.resolve();
        const next = await fixture.readSignature();
        pending -= 1;
        return next;
      },
    });
    expect(result.reached).toBe(true);
    expect(result.elapsedMs).toBe(200);
    expect(result.difference).toBeCloseTo(100 / SIGNATURE_LENGTH, 6);
    expect(fixture.sleeps()).toEqual([200]);
    expect(fixture.requests()).toBe(2);
  });

  it("treats a timeout as a normal false result and stops requesting at the deadline", async () => {
    const base = frame(100);
    const fixture = harness([base]);
    const result = await waitForScreen({
      kind: "change",
      timeoutMs: 500,
      now: fixture.now,
      sleep: fixture.sleep,
      assertAvailable: () => undefined,
      readSignature: fixture.readSignature,
    });
    expect(result).toEqual({ reached: false, elapsedMs: 500, difference: 0 });
    expect(fixture.sleeps()).toEqual([200, 200, 100]);
    expect(fixture.requests()).toBe(3);
  });

  it("returns idle after the screen stays still for quiet_ms", async () => {
    const base = frame(100);
    const fixture = harness([base]);
    const result = await waitForScreen({
      kind: "idle",
      timeoutMs: 3_000,
      quietMs: 800,
      now: fixture.now,
      sleep: fixture.sleep,
      assertAvailable: () => undefined,
      readSignature: fixture.readSignature,
    });
    expect(result.reached).toBe(true);
    expect(result.elapsedMs).toBe(800);
    expect(result.difference).toBe(0);
    expect(fixture.sleeps()).toEqual([200, 200, 200, 200]);
  });

  it("restarts the quiet time when the screen changes", async () => {
    const base = frame(100);
    const moved = withCells(base, 100, 80);
    const fixture = harness([base, moved, moved, moved, moved, moved]);
    const result = await waitForScreen({
      kind: "idle",
      timeoutMs: 3_000,
      quietMs: 800,
      now: fixture.now,
      sleep: fixture.sleep,
      assertAvailable: () => undefined,
      readSignature: fixture.readSignature,
    });
    expect(result.reached).toBe(true);
    expect(result.elapsedMs).toBe(1_000);
    expect(fixture.requests()).toBe(6);
  });

  it("times out idle waits while the screen keeps changing", async () => {
    const frames: Uint8Array[] = [frame(0)];
    for (let step = 1; step <= 6; step++) frames.push(frame(step * 30));
    const fixture = harness(frames);
    const result = await waitForScreen({
      kind: "idle",
      timeoutMs: 1_000,
      quietMs: 400,
      now: fixture.now,
      sleep: fixture.sleep,
      assertAvailable: () => undefined,
      readSignature: fixture.readSignature,
    });
    expect(result.reached).toBe(false);
    expect(result.elapsedMs).toBe(1_000);
    expect(fixture.requests()).toBe(5);
  });

  it("ends the wait when availability fails, such as pause, closed screen or disconnect", async () => {
    const base = frame(100);
    const fixture = harness([base, base]);
    let calls = 0;
    const waiting = waitForScreen({
      kind: "change",
      timeoutMs: 5_000,
      now: fixture.now,
      sleep: fixture.sleep,
      readSignature: fixture.readSignature,
      assertAvailable: () => {
        calls += 1;
        if (calls >= 2) throw new Error("The user paused all agents in Ghosthands. Wait until they resume.");
      },
    });
    await expect(waiting).rejects.toThrow(/paused all agents/);
    expect(fixture.sleeps()).toEqual([200]);
    expect(fixture.requests()).toBe(1);
  });

  it("prefers the availability error when reading the next signature fails", async () => {
    const base = frame(100);
    let calls = 0;
    const fixture = harness([base], { rejectRead: (call) => (call === 2 ? new Error("screen gone") : undefined) });
    const waiting = waitForScreen({
      kind: "change",
      timeoutMs: 5_000,
      now: fixture.now,
      sleep: fixture.sleep,
      readSignature: fixture.readSignature,
      assertAvailable: () => {
        calls += 1;
        if (calls >= 3) throw new Error("The screen is not running. Open the screen and try again.");
      },
    });
    await expect(waiting).rejects.toThrow(/screen is not running/);
  });

  it("rejects signatures of the wrong size", async () => {
    const fixture = harness([new Uint8Array(10)]);
    await expect(
      waitForScreen({
        kind: "change",
        timeoutMs: 1_000,
        now: fixture.now,
        sleep: fixture.sleep,
        assertAvailable: () => undefined,
        readSignature: fixture.readSignature,
      }),
    ).rejects.toThrow(/expected 2048/);
  });
});
