import { describe, expect, it } from "vitest";
import type { SettleOptions } from "../reader/screen-reader.js";
import type { UiNode } from "../ui-tree.js";
import { waitForPage } from "./page-wait.js";

function node(overrides: Partial<UiNode> = {}): UiNode {
  return {
    text: "",
    description: "",
    resourceId: "",
    className: "android.widget.TextView",
    packageName: "com.example",
    clickable: false,
    scrollable: false,
    focused: false,
    checked: undefined,
    enabled: true,
    visibleToUser: true,
    bounds: { left: 0, top: 0, right: 100, bottom: 100 },
    ...overrides,
  };
}

function frame(id = "content"): UiNode {
  return node({ className: "android.widget.FrameLayout", resourceId: `com.example:id/${id}`, bounds: { left: 0, top: 0, right: 1080, bottom: 2400 } });
}

function button(text: string, id = "button", top = 300): UiNode {
  return node({
    text,
    resourceId: `com.example:id/${id}`,
    className: "android.widget.Button",
    clickable: true,
    bounds: { left: 100, top, right: 900, bottom: top + 200 },
  });
}

function page(...nodes: UiNode[]): UiNode[] {
  return [frame(), ...nodes];
}

function clockNode(overrides: Partial<UiNode> = {}): UiNode {
  return node({ resourceId: "com.example:id/clock", bounds: { left: 800, top: 100, right: 1040, bottom: 160 }, ...overrides });
}

function fakeClock() {
  let time = 0;
  const sleeps: number[] = [];
  return {
    now: () => time,
    sleep: async (ms: number) => {
      sleeps.push(ms);
      time += ms;
    },
    time: () => time,
    sleeps,
  };
}

interface ScheduledChange {
  readonly at: number;
  readonly nodes: readonly UiNode[];
  readonly events?: number | undefined;
}

/** A fake helper that waits and numbers events the way ScreenReaderServer.java does. */
function fakeJavaReader(
  clock: ReturnType<typeof fakeClock>,
  options: {
    readonly initial: readonly UiNode[];
    readonly initialEvents?: number | undefined;
    readonly initialChangedAt?: number | undefined;
    readonly changes?: readonly ScheduledChange[];
    readonly lookDelay?: (call: number) => number;
  },
) {
  let events = options.initialEvents ?? 0;
  let changedAt = options.initialChangedAt ?? 0;
  let nodes = options.initial;
  const changes = [...(options.changes ?? [])].sort((a, b) => a.at - b.at);
  const settleCalls: Array<SettleOptions | undefined> = [];

  const applyUntil = (target: number): void => {
    for (;;) {
      const next = changes[0];
      if (next === undefined || next.at > target) return;
      changes.shift();
      events = next.events ?? events + 1;
      changedAt = next.at;
      nodes = next.nodes;
    }
  };

  const read = async (settle?: SettleOptions) => {
    settleCalls.push(settle);
    applyUntil(clock.time());
    if (settle === undefined) {
      const resultNodes = nodes;
      const resultEvents = events;
      const delay = options.lookDelay?.(settleCalls.length) ?? 0;
      if (delay > 0) {
        await clock.sleep(delay);
        applyUntil(clock.time());
      }
      return { nodes: resultNodes, events: resultEvents };
    }
    const begin = clock.time();
    const firstDeadline = begin + settle.firstMs;
    while (events <= settle.after && clock.time() < firstDeadline) {
      const next = changes[0];
      const target = next !== undefined && next.at < firstDeadline ? next.at : firstDeadline;
      const wait = Math.max(0, target - clock.time());
      if (wait > 0) await clock.sleep(wait);
      applyUntil(clock.time());
    }
    if (events <= settle.after) return { nodes, events };
    const maxDeadline = begin + settle.maxMs;
    while (clock.time() < maxDeadline && clock.time() - changedAt < settle.quietMs) {
      const quietDeadline = changedAt + settle.quietMs;
      const next = changes[0];
      let target = Math.min(maxDeadline, quietDeadline);
      if (next !== undefined && next.at > clock.time() && next.at < target) target = next.at;
      const wait = Math.max(0, target - clock.time());
      if (wait > 0) await clock.sleep(wait);
      applyUntil(clock.time());
    }
    return { nodes, events };
  };

  return { read, settleCalls };
}

describe("waitForPage", () => {
  it("finishes at once when the page changed before the first read", async () => {
    const clock = fakeClock();
    const before = page(button("Old"));
    const after = page(button("New"));
    const reader = fakeJavaReader(clock, { initial: after, initialEvents: 2, initialChangedAt: -1000 });
    const result = await waitForPage({
      read: reader.read,
      before: { nodes: before, events: 1 },
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(result.why).toBe("changed");
    expect(result.changed).toBe(true);
    expect(result.reads).toBe(2);
    expect(result.nodes).toEqual(after);
    expect(reader.settleCalls[0]).toEqual({ after: 1, firstMs: 1200, quietMs: 100, maxMs: 5000 });
  });

  it("waits for a new page that opens after 300 ms", async () => {
    const clock = fakeClock();
    const before = page(button("Old"));
    const after = page(button("New"));
    const reader = fakeJavaReader(clock, { initial: before, initialEvents: 1, changes: [{ at: 300, nodes: after }] });
    const result = await waitForPage({
      read: reader.read,
      before: { nodes: before, events: 1 },
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(result.why).toBe("changed");
    expect(result.changed).toBe(true);
    expect(result.reads).toBe(2);
    expect(result.nodes).toEqual(after);
  });

  it("waits for a new page that opens after 900 ms", async () => {
    const clock = fakeClock();
    const before = page(button("Old"));
    const after = page(button("New"));
    const reader = fakeJavaReader(clock, { initial: before, initialEvents: 1, changes: [{ at: 900, nodes: after }] });
    const result = await waitForPage({
      read: reader.read,
      before: { nodes: before, events: 1 },
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(result.why).toBe("changed");
    expect(result.changed).toBe(true);
    expect(result.reads).toBe(2);
    expect(result.nodes).toEqual(after);
  });

  it("waits for a page that fades in over several reads", async () => {
    const clock = fakeClock();
    const old = page(button("Old"));
    const one = page(button("One"));
    const two = page(button("One"), button("Two", "two", 550));
    const three = page(button("One"), button("Two", "two", 550), button("Three", "three", 800));
    const reader = fakeJavaReader(clock, {
      initial: old,
      initialEvents: 0,
      changes: [
        { at: 300, nodes: one },
        { at: 600, nodes: two },
        { at: 900, nodes: three },
      ],
    });
    const result = await waitForPage({
      read: reader.read,
      before: { nodes: old, events: 0 },
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(result.why).toBe("changed");
    expect(result.reads).toBe(4);
    expect(result.nodes.length).toBe(4);
  });

  it("finishes as unchanged when the page stays the same as before", async () => {
    const clock = fakeClock();
    const before = page(button("Open"));
    const reader = fakeJavaReader(clock, { initial: before, initialEvents: 1 });
    const result = await waitForPage({
      read: reader.read,
      before: { nodes: before, events: 1 },
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(result.why).toBe("unchanged");
    expect(result.changed).toBe(false);
    expect(result.reads).toBe(2);
    expect(clock.time()).toBe(1500);
  });

  it("finishes when it holds still and there is no before", async () => {
    const clock = fakeClock();
    const current = page(button("Open"));
    const reader = fakeJavaReader(clock, { initial: current, initialEvents: 1 });
    const result = await waitForPage({ read: reader.read, now: clock.now, sleep: clock.sleep });
    expect(result.why).toBe("changed");
    expect(result.changed).toBe(true);
    expect(result.reads).toBe(2);
    expect(reader.settleCalls[0]).toBeUndefined();
    expect(clock.time()).toBe(300);
  });

  it("does not return the page the user opened by hand when the before is old", async () => {
    const clock = fakeClock();
    const oldBefore = page(button("A", "a"));
    const userPage = page(button("B", "b"));
    const reader = fakeJavaReader(clock, { initial: userPage, initialEvents: 2, initialChangedAt: -1000 });
    const result = await waitForPage({
      read: reader.read,
      before: { nodes: oldBefore, events: 1 },
      minMs: 400,
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(result.why).toBe("unchanged");
    expect(result.changed).toBe(false);
    expect(result.nodes).toEqual(userPage);
    expect(clock.time()).toBeGreaterThanOrEqual(1200);
  });

  it("takes the first read as the new before when the before is old, then waits for a change from it", async () => {
    const clock = fakeClock();
    const oldBefore = page(button("A", "a"));
    const userPage = page(button("B", "b"));
    const nextPage = page(button("C", "c"));
    const reader = fakeJavaReader(clock, {
      initial: userPage,
      initialEvents: 2,
      initialChangedAt: -1000,
      changes: [{ at: 600, nodes: nextPage }],
    });
    const result = await waitForPage({
      read: reader.read,
      before: { nodes: oldBefore, events: 1 },
      minMs: 400,
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(result.why).toBe("changed");
    expect(result.changed).toBe(true);
    expect(result.nodes).toEqual(nextPage);
    expect(clock.time()).toBe(1000);
  });

  it("does not accept a change before minMs has passed", async () => {
    const clock = fakeClock();
    const current = page(button("Open"));
    const read = async () => ({ nodes: current, events: 1 });
    const result = await waitForPage({ read, minMs: 400, now: clock.now, sleep: clock.sleep });
    expect(result.why).toBe("changed");
    expect(result.changed).toBe(true);
    expect(clock.time()).toBe(400);
  });

  it("counts a scrolled list as changed even when only positions moved", async () => {
    const clock = fakeClock();
    const row = (text: string, id: string, top: number): UiNode =>
      node({ text, resourceId: `com.example:id/${id}`, bounds: { left: 100, top, right: 900, bottom: top + 120 } });
    const before = [frame(), row("One", "one", 300), row("Two", "two", 440), row("Three", "three", 580)];
    const scrolled = [frame(), row("One", "one", 180), row("Two", "two", 320), row("Three", "three", 460)];
    const reader = fakeJavaReader(clock, { initial: scrolled, initialEvents: 2, initialChangedAt: -1000 });
    const result = await waitForPage({
      read: reader.read,
      before: { nodes: before, events: 1 },
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(result.why).toBe("changed");
    expect(result.changed).toBe(true);
    expect(result.nodes).toEqual(scrolled);
    expect(result.reads).toBe(2);
  });

  it("does not let a ticking clock keep it waiting", async () => {
    const clock = fakeClock();
    const before = page(button("Open"), clockNode({ text: "12:00" }));
    const ticking = page(button("Open"), clockNode({ text: "12:01" }));
    const reader = fakeJavaReader(clock, {
      initial: before,
      initialEvents: 1,
      changes: [{ at: 1000, nodes: ticking }],
    });
    const result = await waitForPage({
      read: reader.read,
      before: { nodes: before, events: 1 },
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(result.why).toBe("unchanged");
    expect(result.changed).toBe(false);
    expect(result.reads).toBe(2);
    expect(clock.time()).toBe(1400);
  });

  it("ignores the status bar and system UI", async () => {
    const clock = fakeClock();
    const status = (text: string): UiNode =>
      node({ packageName: "com.android.systemui", text, bounds: { left: 0, top: 0, right: 1080, bottom: 80 } });
    const before = [frame(), status("12:00"), button("Open")];
    const ticking = [frame(), status("12:01"), button("Open")];
    const reader = fakeJavaReader(clock, {
      initial: before,
      initialEvents: 1,
      changes: [{ at: 1000, nodes: ticking }],
    });
    const result = await waitForPage({
      read: reader.read,
      before: { nodes: before, events: 1 },
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(result.why).toBe("unchanged");
    expect(result.reads).toBe(2);
  });

  it("treats only texts of a few nodes that keep changing as still", async () => {
    const clock = fakeClock();
    const label = (text: string, id: string, top: number): UiNode =>
      node({ text, resourceId: `com.example:id/${id}`, bounds: { left: 100, top, right: 500, bottom: top + 80 } });
    const before = page(button("Open"), label("first", "a", 700), label("second", "b", 850));
    const changes: ScheduledChange[] = [];
    for (let index = 1; index <= 7; index++) {
      const at = index * 150;
      changes.push({
        at,
        nodes: page(button("Open"), label(`first ${index}`, "a", 700), label(`second ${index}`, "b", 850)),
      });
    }
    const reader = fakeJavaReader(clock, { initial: before, initialEvents: 1, changes });
    const result = await waitForPage({
      read: reader.read,
      before: { nodes: before, events: 1 },
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(result.why).toBe("unchanged");
    expect(result.changed).toBe(false);
    expect(clock.time()).toBeGreaterThanOrEqual(1200);
  });

  it("ignores a progress bar that keeps moving", async () => {
    const clock = fakeClock();
    const progress = (top: number, right: number): UiNode =>
      node({
        className: "android.widget.ProgressBar",
        resourceId: "com.example:id/progress",
        bounds: { left: 100, top, right, bottom: top + 40 },
      });
    const before = page(button("Open"), progress(700, 200));
    const moved = page(button("Open"), progress(710, 300));
    const reader = fakeJavaReader(clock, {
      initial: before,
      initialEvents: 1,
      changes: [{ at: 1000, nodes: moved }],
    });
    const result = await waitForPage({
      read: reader.read,
      before: { nodes: before, events: 1 },
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(result.why).toBe("unchanged");
    expect(result.changed).toBe(false);
  });

  it("waits until the limit while a list keeps loading", async () => {
    const clock = fakeClock();
    const list = (count: number): UiNode[] =>
      page(...Array.from({ length: count }, (_, index) => button(`Row ${count + index}`, `row-${count}-${index}`, 300 + index * 220)));
    const changes: ScheduledChange[] = [];
    for (let index = 2; index <= 40; index++) {
      changes.push({ at: (index - 1) * 150, nodes: list(index) });
    }
    const reader = fakeJavaReader(clock, { initial: list(1), initialEvents: 1, changes });
    const result = await waitForPage({ read: reader.read, now: clock.now, sleep: clock.sleep });
    expect(result.why).toBe("timeout");
    expect(clock.time()).toBeGreaterThanOrEqual(5000);
    expect(result.reads).toBeGreaterThan(2);
    expect(result.nodes.length).toBeGreaterThan(2);
  });

  it("keeps reading when an empty or almost empty page comes first", async () => {
    const clock = fakeClock();
    const before = page(button("Old"));
    const after = page(button("New"));
    const reader = fakeJavaReader(clock, {
      initial: [],
      initialEvents: 1,
      changes: [
        { at: 100, nodes: [frame()] },
        { at: 600, nodes: after },
      ],
    });
    const result = await waitForPage({
      read: reader.read,
      before: { nodes: before, events: 1 },
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(result.why).toBe("changed");
    expect(result.reads).toBe(4);
    expect(clock.time()).toBe(1000);
    expect(result.nodes).toEqual(after);
  });

  it("counts a switch that flips as a change", async () => {
    const clock = fakeClock();
    const toggle = (checked: boolean): UiNode =>
      node({
        resourceId: "com.example:id/switch",
        className: "android.widget.Switch",
        clickable: true,
        checked,
        bounds: { left: 100, top: 500, right: 900, bottom: 650 },
      });
    const before = page(toggle(false));
    const after = page(toggle(true));
    const reader = fakeJavaReader(clock, { initial: after, initialEvents: 2, initialChangedAt: -1000 });
    const result = await waitForPage({
      read: reader.read,
      before: { nodes: before, events: 1 },
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(result.why).toBe("changed");
    expect(result.changed).toBe(true);
    expect(result.reads).toBe(2);
    expect(result.nodes).toEqual(after);
  });

  it("lets a reader error out in the middle", async () => {
    const clock = fakeClock();
    const before = page(button("Old"));
    let reads = 0;
    const waiting = waitForPage({
      read: async () => {
        reads += 1;
        if (reads >= 3) throw new Error("The screen reader stopped.");
        return { nodes: page(button(`Page ${reads}`, `page-${reads}`)), events: reads };
      },
      before: { nodes: before, events: 0 },
      now: clock.now,
      sleep: clock.sleep,
    });
    await expect(waiting).rejects.toThrow("The screen reader stopped.");
    expect(reads).toBe(3);
  });

  it("stops at the 5000 ms limit and gives the newest read", async () => {
    const clock = fakeClock();
    const before = page(button("Old"));
    let reads = 0;
    const result = await waitForPage({
      read: async () => {
        reads += 1;
        return { nodes: page(button(`Page ${reads}`, `page-${reads}`)), events: reads };
      },
      before: { nodes: before, events: 0 },
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(result.why).toBe("timeout");
    expect(result.changed).toBe(true);
    expect(clock.time()).toBe(5000);
    expect(result.reads).toBe(125);
    expect(result.nodes[1]?.text).toBe("Page 125");
  });

  it("reads once more at the limit when a slow first read gave the old page", async () => {
    const clock = fakeClock();
    const before = page(button("Old"));
    const after = page(button("New"));
    let reads = 0;
    const result = await waitForPage({
      read: async () => {
        reads += 1;
        if (reads === 1) {
          await clock.sleep(5600);
          return { nodes: before, events: 5 };
        }
        return { nodes: after, events: 6 };
      },
      before: { nodes: before, events: 5 },
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(result.why).toBe("timeout");
    expect(result.changed).toBe(true);
    expect(result.nodes).toEqual(after);
    expect(result.reads).toBe(2);
    expect(clock.time()).toBe(5600);
  });

  it("reads once more at the limit and keeps the old page when the second read is still old", async () => {
    const clock = fakeClock();
    const before = page(button("Old"));
    let reads = 0;
    const result = await waitForPage({
      read: async () => {
        reads += 1;
        if (reads === 1) await clock.sleep(5600);
        return { nodes: before, events: 5 };
      },
      before: { nodes: before, events: 5 },
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(result.why).toBe("timeout");
    expect(result.changed).toBe(false);
    expect(result.nodes).toEqual(before);
    expect(result.reads).toBe(2);
    expect(clock.time()).toBe(5600);
  });

  it("needs two slow reads of 1500 ms each before saying unchanged", async () => {
    const clock = fakeClock();
    const before = page(button("Open"));
    const result = await waitForPage({
      read: async () => {
        await clock.sleep(1500);
        return { nodes: before, events: 5 };
      },
      before: { nodes: before, events: 5 },
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(result.why).toBe("unchanged");
    expect(result.changed).toBe(false);
    expect(result.reads).toBe(2);
    expect(clock.time()).toBe(3000);
  });

  it("waits at least 40 ms between settle reads that come back at once", async () => {
    const clock = fakeClock();
    const before = page(button("Open"));
    const result = await waitForPage({
      read: async () => ({ nodes: before, events: 1 }),
      before: { nodes: before, events: 1 },
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(result.why).toBe("unchanged");
    expect(result.reads).toBe(31);
    expect(clock.time()).toBe(1200);
    expect(clock.sleeps.every((ms) => ms === 40)).toBe(true);
  });

  it("waits as unchanged when a clock ticks during an event-free read", async () => {
    const clock = fakeClock();
    const before = page(button("Open"), clockNode({ text: "12:00" }));
    const ticking = page(button("Open"), clockNode({ text: "12:01" }));
    const reader = fakeJavaReader(clock, {
      initial: before,
      initialEvents: 1,
      changes: [{ at: 1000, nodes: ticking }],
    });
    const result = await waitForPage({
      read: reader.read,
      before: { nodes: before, events: 1 },
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(result.why).toBe("unchanged");
    expect(result.changed).toBe(false);
  });

  it("treats a smaller event number after a helper restart as unknown", async () => {
    const clock = fakeClock();
    const before = page(button("Open"));
    const reader = fakeJavaReader(clock, { initial: before, initialEvents: 2 });
    const result = await waitForPage({
      read: reader.read,
      before: { nodes: before, events: 10 },
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(result.why).toBe("unchanged");
    expect(result.changed).toBe(false);
    expect(result.reads).toBe(2);
    expect(reader.settleCalls[0]?.after).toBe(10);
    expect(reader.settleCalls[1]?.after).toBe(2);
    expect(clock.time()).toBe(1500);
  });

  it("does one plain read to learn the event number when the before has none", async () => {
    const clock = fakeClock();
    const before = page(button("Open"));
    const reader = fakeJavaReader(clock, { initial: before, initialEvents: 5 });
    const result = await waitForPage({
      read: reader.read,
      before: { nodes: before },
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(result.why).toBe("unchanged");
    expect(result.changed).toBe(false);
    expect(result.reads).toBe(5);
    expect(reader.settleCalls[0]).toBeUndefined();
    expect(reader.settleCalls[1]).toEqual({ after: 5, firstMs: 300, quietMs: 100, maxMs: 5000 });
    expect(clock.time()).toBe(1200);
  });
});
