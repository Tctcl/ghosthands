import { describe, expect, it } from "vitest";
import { findShapes, toKnownShape, type Crop } from "../../shared/adapters/readers.js";
import { adapterSchema } from "../../shared/adapters/schema.js";
import type { GameProfileFiles } from "../games/store.js";
import { AdapterStore } from "./store.js";
import { AdapterWatcher, holds, readCondition, readValue, scopeOf, type LookArea } from "./watcher.js";

const RED = [200, 20, 20] as const;
const BLUE = [20, 20, 200] as const;

const adapter = adapterSchema.parse({
  package: "com.example.game",
  name: "Example",
  tables: { cost: { knight: 3 } },
  screens: {
    fight: {
      when: [{ area: [0, 0, 0.1, 0.1], color: RED }],
      values: { health: { read: "bar", area: [0.5, 0, 0.4, 0.1], color: RED }, ready: { read: "color", area: [0, 0.5, 0.1, 0.1], color: RED } },
    },
    shop: { when: [{ area: [0, 0, 0.1, 0.1], color: BLUE }], stop: true },
  },
});

/** A phone whose picture is described by a mark colour, a bar and a light. */
function setup() {
  const phone = { mark: RED as readonly number[], health: 80, ready: true, app: "com.example.game" as string | undefined, broken: false };
  let now = 0;
  const watcher = new AdapterWatcher(
    adapter,
    {
      foreground: async () => phone.app,
      size: () => ({ width: 1000, height: 2000 }),
      elements: async () => undefined,
      look: async (areas: readonly LookArea[]) => {
        if (phone.broken) throw new Error("The window is closed.");
        return areas.map(({ area, width, height }): Crop => {
          const data = new Uint8Array(width * height * 4);
          for (let i = 0; i < width * height; i++) {
            const x = i % width;
            const color =
              area[0] === 0.5 ? (x < (phone.health * width) / 100 ? RED : BLUE) : area[1] === 0.5 ? (phone.ready ? RED : BLUE) : phone.mark;
            data.set([...color, 255], i * 4);
          }
          return { width, height, data };
        });
      },
    },
    () => now,
    async (ms) => {
      now += ms;
      await new Promise((resolve) => setImmediate(resolve));
    },
  );
  const look = async (times: number) => {
    for (let i = 0; i < times; i++) {
      now += 100;
      await watcher.lookOnce();
    }
  };
  return { phone, watcher, look, time: () => now };
}

describe("AdapterWatcher", () => {
  it("recognises the screen, then reads its values", async () => {
    const { watcher, look } = setup();
    await look(1);
    expect(watcher.state().screen).toBeUndefined();
    await look(3);
    expect(watcher.state()).toEqual({ screen: "fight", stop: false, values: { health: 80, ready: true } });
  });

  it("ignores a single odd reading", async () => {
    const { phone, watcher, look } = setup();
    await look(4);
    phone.health = 10;
    await look(1);
    phone.health = 80;
    await look(2);
    expect(watcher.state().values["health"]).toBe(80);
    phone.health = 30;
    await look(2);
    expect(watcher.state().values["health"]).toBe(30);
    expect(watcher.history(60_000).filter((change) => change.name === "health")).toMatchObject([
      { from: undefined, to: 80 },
      { from: 80, to: 30 },
    ]);
  });

  it("knows a screen where everything stops, and leaves when another app opens", async () => {
    const { phone, watcher, look } = setup();
    phone.mark = BLUE;
    await look(2);
    expect(watcher.state()).toMatchObject({ screen: "shop", stop: true });
    phone.app = "com.example.other";
    await look(25);
    expect(watcher.state()).toEqual({ screen: undefined, stop: false, values: {} });
  });

  it("waits for a condition and stops watching afterwards", async () => {
    const { phone, watcher } = setup();
    const condition = readCondition(adapter, "health < 50 and screen == 'fight'");
    const met = () => holds(condition, scopeOf(adapter, watcher.state()));
    setTimeout(() => (phone.health = 40), 5);
    expect(await watcher.until(met, 60_000_000, () => undefined)).toBe(true);
    phone.health = 90;
    expect(await watcher.until(met, 1000, () => undefined)).toBe(false);
  });

  it("stops waiting when the agent is paused or the window is gone", async () => {
    const { phone, watcher } = setup();
    const paused = () => {
      throw new Error("Paused.");
    };
    await expect(watcher.until(() => false, 5000, paused)).rejects.toThrow("Paused.");
    phone.broken = true;
    await expect(watcher.until(() => false, 60_000, () => undefined)).rejects.toThrow("The window is closed.");
  });
});

describe("fast looks", () => {
  function framed(options: { fast?: boolean } = {}) {
    const phone = {
      mark: RED as readonly number[],
      health: 80,
      ready: true,
      app: "com.example.game" as string | undefined,
      broken: false,
      foregroundImpl: undefined as (() => Promise<string | undefined>) | undefined,
      beforeLook: undefined as (() => Promise<void> | void) | undefined,
      releaseLook: undefined as (() => void) | undefined,
    };
    let now = 0;
    let lookCalls = 0;
    let activeLooks = 0;
    let maxLooks = 0;
    let foregroundCalls = 0;
    const lookTimes: number[] = [];
    const frameListeners = new Set<(at: number) => void>();
    const fastAdapter = adapterSchema.parse({
      ...adapter,
      fast: options.fast ?? true,
      screens: {
        fight: {
          when: [{ area: [0, 0, 0.1, 0.1], color: RED }],
          values: {
            health: { read: "bar", area: [0.5, 0, 0.4, 0.1], color: RED },
            ready: { read: "color", area: [0, 0.5, 0.1, 0.1], color: RED, looks: 1 },
          },
        },
        shop: { when: [{ area: [0, 0, 0.1, 0.1], color: BLUE }], stop: true },
      },
    });
    const watcher = new AdapterWatcher(
      fastAdapter,
      {
        foreground: () => {
          foregroundCalls++;
          return phone.foregroundImpl === undefined ? Promise.resolve(phone.app) : phone.foregroundImpl();
        },
        size: () => ({ width: 1000, height: 2000 }),
        elements: async () => undefined,
        onFrame: (listener) => {
          frameListeners.add(listener);
          return () => void frameListeners.delete(listener);
        },
        look: async (areas: readonly LookArea[]) => {
          lookCalls++;
          activeLooks++;
          maxLooks = Math.max(maxLooks, activeLooks);
          lookTimes.push(now);
          const snapshot = { mark: phone.mark, health: phone.health, ready: phone.ready };
          try {
            if (phone.beforeLook !== undefined) await phone.beforeLook();
            if (phone.broken) throw new Error("The window is closed.");
            return areas.map(({ area, width, height }): Crop => {
              const data = new Uint8Array(width * height * 4);
              for (let i = 0; i < width * height; i++) {
                const x = i % width;
                const color =
                  area[0] === 0.5
                    ? x < (snapshot.health * width) / 100
                      ? RED
                      : BLUE
                    : area[1] === 0.5
                      ? snapshot.ready
                        ? RED
                        : BLUE
                      : snapshot.mark;
                data.set([...color, 255], i * 4);
              }
              return { width, height, data };
            });
          } finally {
            activeLooks--;
          }
        },
      },
      () => now,
      async (ms) => {
        now += ms;
        await new Promise((resolve) => setImmediate(resolve));
      },
    );
    const tick = async (times = 30): Promise<void> => {
      for (let i = 0; i < times; i++) await new Promise((resolve) => setImmediate(resolve));
    };
    const notifyFrame = (at = now): void => {
      for (const listener of frameListeners) listener(at);
    };
    const frame = async (): Promise<void> => {
      notifyFrame();
      await tick();
    };
    return {
      phone,
      watcher,
      frame,
      notifyFrame,
      tick,
      lookCalls: () => lookCalls,
      lookTimes,
      maxLooks: () => maxLooks,
      foregroundCalls: () => foregroundCalls,
      advance: (ms: number) => {
        now += ms;
      },
    };
  }

  it("looks on every new frame while rules run and fast is on, not on a timer", async () => {
    const fixture = framed();
    const release = fixture.watcher.use(undefined, { rules: true });
    await fixture.tick(40);
    expect(fixture.lookCalls()).toBe(1);
    await fixture.tick(100);
    expect(fixture.lookCalls()).toBe(1);
    await fixture.frame();
    expect(fixture.lookCalls()).toBe(2);
    await fixture.frame();
    expect(fixture.lookCalls()).toBe(3);
    release();
    await fixture.tick();
  });

  it("looks at most 60 times a second", async () => {
    const fixture = framed();
    const release = fixture.watcher.use(undefined, { rules: true });
    await fixture.tick(40);
    for (let i = 0; i < 70; i++) await fixture.frame();
    const times = fixture.lookTimes;
    expect(times.length).toBeGreaterThan(10);
    const mostInSecond = Math.max(...times.map((start) => times.filter((at) => at >= start && at < start + 1000).length));
    expect(mostInSecond).toBeLessThanOrEqual(60);
    release();
    await fixture.tick();
  });

  it("drops frames during a slow look and looks once more on the newest frame", async () => {
    const fixture = framed();
    const release = fixture.watcher.use(undefined, { rules: true });
    await fixture.tick(40);
    expect(fixture.lookCalls()).toBe(1);
    fixture.phone.beforeLook = () =>
      new Promise<void>((resolve) => {
        fixture.phone.releaseLook = resolve;
      });
    await fixture.frame();
    expect(fixture.lookCalls()).toBe(2);
    expect(fixture.maxLooks()).toBe(1);
    fixture.phone.ready = false;
    for (let i = 0; i < 10; i++) {
      fixture.advance(5);
      fixture.notifyFrame();
    }
    await fixture.tick();
    expect(fixture.lookCalls()).toBe(2);
    fixture.phone.beforeLook = undefined;
    fixture.phone.releaseLook?.();
    await fixture.tick(60);
    expect(fixture.lookCalls()).toBe(3);
    expect(fixture.maxLooks()).toBe(1);
    expect(fixture.watcher.state().values["ready"]).toBe(false);
    release();
    await fixture.tick();
  });

  it("checks the app in front next to fast looks, never two at once, and stops acting for another app", async () => {
    const fixture = framed();
    const release = fixture.watcher.use(undefined, { rules: true });
    await fixture.tick(40);
    await fixture.frame();
    await fixture.frame();
    expect(fixture.watcher.state().screen).toBe("fight");
    expect(fixture.watcher.state().values["ready"]).toBe(true);
    const beforeCalls = fixture.foregroundCalls();
    let answer: ((front: string | undefined) => void) | undefined;
    fixture.phone.foregroundImpl = () =>
      new Promise((resolve) => {
        answer = resolve;
      });
    fixture.advance(2100);
    const looksBefore = fixture.lookCalls();
    await fixture.frame();
    expect(fixture.lookCalls()).toBe(looksBefore + 1);
    expect(fixture.foregroundCalls()).toBe(beforeCalls + 1);
    await fixture.frame();
    expect(fixture.foregroundCalls()).toBe(beforeCalls + 1);
    expect(fixture.lookCalls()).toBe(looksBefore + 2);
    expect(answer).toBeDefined();
    answer?.("com.example.other");
    await fixture.tick(40);
    expect(fixture.watcher.state().screen).toBeUndefined();
    const looksBeforeOther = fixture.lookCalls();
    await fixture.frame();
    expect(fixture.watcher.state().screen).toBeUndefined();
    expect(fixture.lookCalls()).toBe(looksBeforeOther);
    release();
    await fixture.tick();
  });

  it("uses looks 1 only while rules run", async () => {
    const fixture = framed();
    const release = fixture.watcher.use(undefined, { rules: true });
    await fixture.tick(40);
    await fixture.frame();
    await fixture.frame();
    expect(fixture.watcher.state().screen).toBe("fight");
    expect(fixture.watcher.state().values["ready"]).toBe(true);
    release();
    await fixture.tick(60);
    fixture.phone.ready = false;
    await fixture.watcher.lookOnce();
    expect(fixture.watcher.state().values["ready"]).toBe(true);
    await fixture.watcher.lookOnce();
    expect(fixture.watcher.state().values["ready"]).toBe(false);
  });
});

describe("readValue", () => {
  it("gives a clock in seconds and respects the range", () => {
    // One column per shape: two known letters around a colon.
    const width = 40;
    const height = 64;
    const data = new Uint8Array(width * height * 4);
    const fill = (x0: number, x1: number, y0: number, y1: number) => {
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) data.set([255, 255, 255, 255], (y * width + x) * 4);
    };
    for (const x of [2, 24, 32]) fill(x, x + 6, 16, 48);
    fill(14, 18, 22, 26);
    fill(14, 18, 36, 40);
    const one = toKnownShape("1", findShapes({ width, height, data })[0] ?? { ratio: 0, cells: new Float32Array(192) });
    const withDigits = { ...adapter, sets: { digits: { kind: "shapes" as const, items: [one] } } };
    const reader = { read: "shapes" as const, set: "digits", area: [0, 0, 1, 1] as [number, number, number, number], ink: "light" as const };
    expect(readValue(withDigits, reader, { width, height, data })).toBe(71);
    expect(readValue(withDigits, { ...reader, range: [0, 60] }, { width, height, data })).toBeUndefined();
  });
});

describe("text values", () => {
  it("reads a box again only when it changed, and doubts uncertain letters", async () => {
    const phone = { shade: 0, text: "1o", certainty: 0.9 };
    let reads = 0;
    let now = 0;
    const watcher = new AdapterWatcher(
      adapterSchema.parse({
        package: "com.example.game",
        name: "Example",
        screens: {
          fight: {
            when: [{ area: [0, 0, 0.1, 0.1], color: RED }],
            values: { elixir: { read: "text", area: [0.5, 0, 0.1, 0.1], range: [0, 10] } },
          },
        },
      }),
      {
        foreground: async () => "com.example.game",
        size: () => ({ width: 1000, height: 2000 }),
        elements: async () => undefined,
        look: async (areas) =>
          areas.map(({ area, width, height }): Crop => {
            const data = new Uint8Array(width * height * 4);
            for (let i = 0; i < width * height; i++) data.set(area[0] === 0.5 ? [phone.shade, 0, 0, 255] : [...RED, 255], i * 4);
            return { width, height, data };
          }),
        text: async () => {
          reads++;
          return { text: phone.text, certainty: phone.certainty };
        },
      },
      () => now,
      async (ms) => void (now += ms),
    );
    const look = async (times: number) => {
      for (let i = 0; i < times; i++) await watcher.lookOnce();
    };
    await look(6);
    expect(watcher.state().values["elixir"]).toBe(10);
    expect(reads).toBe(1);
    Object.assign(phone, { shade: 200, text: "7", certainty: 0.4 });
    await look(5);
    expect(reads).toBe(2);
    expect(watcher.state().values["elixir"]).toBeUndefined();
  });
});

describe("readCondition", () => {
  it("names what the adapter can read when a value doesn't exist", () => {
    expect(() => readCondition(adapter, "mana > 3")).toThrow(/no value named mana. It can read: screen, health, ready/);
    expect(() => readCondition(adapter, "health > price['x']")).toThrow(/no table named price/);
  });
});

describe("AdapterStore", () => {
  const files = new Map<string, string>();
  const store = new AdapterStore({
    list: () => [...files.keys()],
    read: (name) => files.get(name),
    write: (name, content) => void files.set(name, content),
    remove: (name) => void files.delete(name),
  } satisfies GameProfileFiles);

  it("keeps one adapter per app and skips broken files", () => {
    store.save(adapter);
    files.set("com.broken.app.json", "{");
    files.set("com.other.name.json", JSON.stringify(adapter));
    expect(store.list().map((item) => item.package)).toEqual(["com.example.game"]);
    expect(store.get("../../secrets")).toBeUndefined();
    expect(store.delete("com.example.game")).toBe(true);
    expect(store.list()).toEqual([]);
  });

  it("says what to fix", () => {
    expect(() => store.save({ package: "com.example.game", name: "X", screens: { a: { when: [] } } })).toThrow(/screens\.a\.when/);
  });
});
