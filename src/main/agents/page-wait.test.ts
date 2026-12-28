import { describe, expect, it } from "vitest";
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
  return {
    now: () => time,
    sleep: async (ms: number) => {
      time += ms;
    },
    time: () => time,
  };
}

describe("waitForPage", () => {
  it("finishes at once when the page changed before the first read", async () => {
    const clock = fakeClock();
    const before = page(button("Old"));
    const after = page(button("New"));
    const result = await waitForPage({ read: async () => after, before, now: clock.now, sleep: clock.sleep });
    expect(result.why).toBe("changed");
    expect(result.changed).toBe(true);
    expect(result.reads).toBe(2);
    expect(clock.time()).toBe(120);
    expect(result.nodes).toBe(after);
  });

  it("waits for a new page that opens after 300 ms", async () => {
    const clock = fakeClock();
    const before = page(button("Old"));
    const after = page(button("New"));
    const result = await waitForPage({
      read: async () => (clock.time() >= 300 ? after : before),
      before,
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(result.why).toBe("changed");
    expect(result.changed).toBe(true);
    expect(result.reads).toBe(5);
    expect(clock.time()).toBe(480);
    expect(result.nodes).toBe(after);
  });

  it("waits for a new page that opens after 900 ms", async () => {
    const clock = fakeClock();
    const before = page(button("Old"));
    const after = page(button("New"));
    const result = await waitForPage({
      read: async () => (clock.time() >= 900 ? after : before),
      before,
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(result.why).toBe("changed");
    expect(result.reads).toBe(10);
    expect(clock.time()).toBe(1080);
    expect(result.nodes).toBe(after);
  });

  it("waits for a page that fades in over several reads", async () => {
    const clock = fakeClock();
    const before = page(button("Old"));
    const pages = [
      page(button("One")),
      page(button("One"), button("Two", "two", 550)),
      page(button("One"), button("Two", "two", 550), button("Three", "three", 800)),
      page(button("One"), button("Two", "two", 550), button("Three", "three", 800)),
    ];
    let reads = 0;
    const result = await waitForPage({
      read: async () => pages[Math.min(reads++, pages.length - 1)] ?? [],
      before,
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
    const result = await waitForPage({ read: async () => before, before, now: clock.now, sleep: clock.sleep });
    expect(result.why).toBe("unchanged");
    expect(result.changed).toBe(false);
    expect(result.reads).toBe(11);
    expect(clock.time()).toBe(1200);
  });

  it("finishes when it holds still and there is no before", async () => {
    const clock = fakeClock();
    const current = page(button("Open"));
    const result = await waitForPage({ read: async () => current, now: clock.now, sleep: clock.sleep });
    expect(result.why).toBe("changed");
    expect(result.changed).toBe(true);
    expect(result.reads).toBe(2);
    expect(clock.time()).toBe(120);
  });

  it("does not return the page the user opened by hand when the before is old", async () => {
    const clock = fakeClock();
    const oldBefore = page(button("A", "a"));
    const userPage = page(button("B", "b"));
    const result = await waitForPage({
      read: async () => userPage,
      before: oldBefore,
      minMs: 400,
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(result.why).toBe("unchanged");
    expect(result.changed).toBe(false);
    expect(result.nodes).toBe(userPage);
    expect(clock.time()).toBe(1200);
  });

  it("takes the first read as the new before when the before is old, then waits for a change from it", async () => {
    const clock = fakeClock();
    const oldBefore = page(button("A", "a"));
    const userPage = page(button("B", "b"));
    const nextPage = page(button("C", "c"));
    const result = await waitForPage({
      read: async () => (clock.time() >= 600 ? nextPage : userPage),
      before: oldBefore,
      minMs: 400,
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(result.why).toBe("changed");
    expect(result.changed).toBe(true);
    expect(result.nodes).toBe(nextPage);
    expect(clock.time()).toBe(720);
  });

  it("does not accept a change before minMs has passed", async () => {
    const clock = fakeClock();
    const oldPage = page(button("A", "a"));
    const newPage = page(button("B", "b"));
    const result = await waitForPage({
      read: async () => (clock.time() >= 200 ? newPage : oldPage),
      before: oldPage,
      minMs: 400,
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(result.why).toBe("changed");
    expect(result.changed).toBe(true);
    expect(result.nodes).toBe(newPage);
    expect(clock.time()).toBe(480);
  });

  it("counts a scrolled list as changed even when only positions moved", async () => {
    const clock = fakeClock();
    const row = (text: string, id: string, top: number): UiNode =>
      node({ text, resourceId: `com.example:id/${id}`, bounds: { left: 100, top, right: 900, bottom: top + 120 } });
    const before = [frame(), row("One", "one", 300), row("Two", "two", 440), row("Three", "three", 580)];
    const scrolled = [frame(), row("One", "one", 180), row("Two", "two", 320), row("Three", "three", 460)];
    const result = await waitForPage({ read: async () => scrolled, before, now: clock.now, sleep: clock.sleep });
    expect(result.why).toBe("changed");
    expect(result.changed).toBe(true);
    expect(result.nodes).toBe(scrolled);
    expect(result.reads).toBe(2);
    expect(clock.time()).toBe(120);
  });

  it("does not let a ticking clock keep it waiting", async () => {
    const clock = fakeClock();
    const before = page(button("Open"), clockNode({ text: "12:00" }));
    let reads = 0;
    const result = await waitForPage({
      read: async () => page(button("Open"), clockNode({ text: `12:${String(++reads).padStart(2, "0")}` })),
      before,
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(result.why).toBe("unchanged");
    expect(result.changed).toBe(false);
    expect(clock.time()).toBe(1200);
  });

  it("ignores the status bar and system UI", async () => {
    const clock = fakeClock();
    const status = (text: string): UiNode =>
      node({ packageName: "com.android.systemui", text, bounds: { left: 0, top: 0, right: 1080, bottom: 80 } });
    const before = [frame(), status("12:00"), button("Open")];
    let reads = 0;
    const result = await waitForPage({
      read: async () => [frame(), status(`12:${String(++reads).padStart(2, "0")}`), button("Open")],
      before,
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(result.why).toBe("unchanged");
    expect(clock.time()).toBe(1200);
  });

  it("treats only texts of a few nodes that keep changing as still", async () => {
    const clock = fakeClock();
    const label = (text: string, id: string, top: number): UiNode =>
      node({ text, resourceId: `com.example:id/${id}`, bounds: { left: 100, top, right: 500, bottom: top + 80 } });
    const before = page(button("Open"), label("first", "a", 700), label("second", "b", 850));
    let reads = 0;
    const result = await waitForPage({
      read: async () => {
        const n = ++reads;
        return page(button("Open"), label(`first ${n}`, "a", 700), label(`second ${n}`, "b", 850));
      },
      before,
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(result.why).toBe("unchanged");
    expect(result.changed).toBe(false);
    expect(clock.time()).toBe(1200);
  });

  it("ignores a progress bar that keeps moving", async () => {
    const clock = fakeClock();
    const before = page(button("Open"), node({ className: "android.widget.ProgressBar", resourceId: "com.example:id/progress" }));
    let reads = 0;
    const result = await waitForPage({
      read: async () =>
        page(
          button("Open"),
          node({
            className: "android.widget.ProgressBar",
            resourceId: "com.example:id/progress",
            bounds: { left: 100, top: 700 + (++reads) * 10, right: 100 + reads * 30, bottom: 740 },
          }),
        ),
      before,
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(result.why).toBe("unchanged");
    expect(clock.time()).toBe(1200);
  });

  it("waits until the limit while a list keeps loading", async () => {
    const clock = fakeClock();
    const list = (count: number): UiNode[] =>
      page(...Array.from({ length: count }, (_, index) => button(`Row ${count + index}`, `row-${count}-${index}`, 300 + index * 220)));
    const result = await waitForPage({ read: async () => list(1 + (clock.time() / 120)), now: clock.now, sleep: clock.sleep });
    expect(result.why).toBe("timeout");
    expect(clock.time()).toBe(3000);
    expect(result.reads).toBe(25);
    expect(result.nodes.length).toBe(26);
  });

  it("keeps reading when an empty or almost empty page comes first", async () => {
    const clock = fakeClock();
    const before = page(button("Old"));
    const after = page(button("New"));
    const result = await waitForPage({
      read: async () => {
        const at = clock.time();
        if (at < 360) return at < 240 ? [] : [frame()];
        return after;
      },
      before,
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(result.why).toBe("changed");
    expect(result.reads).toBe(5);
    expect(clock.time()).toBe(480);
    expect(result.nodes).toBe(after);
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
    const result = await waitForPage({ read: async () => after, before, now: clock.now, sleep: clock.sleep });
    expect(result.why).toBe("changed");
    expect(result.changed).toBe(true);
    expect(result.reads).toBe(2);
    expect(clock.time()).toBe(120);
  });

  it("lets a reader error out in the middle", async () => {
    const clock = fakeClock();
    const before = page(button("Old"));
    let reads = 0;
    const waiting = waitForPage({
      read: async () => {
        reads += 1;
        if (reads >= 3) throw new Error("The screen reader stopped.");
        return page(button(`Page ${reads}`, `page-${reads}`));
      },
      before,
      now: clock.now,
      sleep: clock.sleep,
    });
    await expect(waiting).rejects.toThrow("The screen reader stopped.");
    expect(reads).toBe(3);
  });

  it("stops at the 3000 ms limit and gives the newest read", async () => {
    const clock = fakeClock();
    const before = page(button("Old"));
    let reads = 0;
    const result = await waitForPage({
      read: async () => {
        reads += 1;
        return page(button(`Page ${reads}`, `page-${reads}`));
      },
      before,
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(result.why).toBe("timeout");
    expect(result.changed).toBe(true);
    expect(clock.time()).toBe(3000);
    expect(result.reads).toBe(25);
    expect(result.nodes[1]?.text).toBe("Page 25");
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
          return before;
        }
        return after;
      },
      before,
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(result.why).toBe("timeout");
    expect(result.changed).toBe(true);
    expect(result.nodes).toBe(after);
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
        return before;
      },
      before,
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(result.why).toBe("timeout");
    expect(result.changed).toBe(false);
    expect(result.nodes).toBe(before);
    expect(result.reads).toBe(2);
    expect(clock.time()).toBe(5600);
  });

  it("needs two slow reads of 1500 ms each before saying unchanged", async () => {
    const clock = fakeClock();
    const before = page(button("Open"));
    const result = await waitForPage({
      read: async () => {
        await clock.sleep(1500);
        return before;
      },
      before,
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(result.why).toBe("unchanged");
    expect(result.changed).toBe(false);
    expect(result.reads).toBe(2);
    expect(clock.time()).toBe(3000);
  });

  it("counts read time and reads about every 120 ms", async () => {
    const clock = fakeClock();
    const before = page(button("Old"));
    const after = page(button("New"));
    const starts: number[] = [];
    const result = await waitForPage({
      read: async () => {
        starts.push(clock.time());
        await clock.sleep(50);
        return starts.length >= 4 ? after : before;
      },
      before,
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(result.why).toBe("changed");
    expect(starts).toEqual([0, 120, 240, 360, 480]);
    expect(clock.time()).toBe(530);
  });
});
