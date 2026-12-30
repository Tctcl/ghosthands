import { describe, expect, it } from "vitest";
import type { Crop } from "../../shared/adapters/readers.js";
import type { AdapterMoveResult } from "../../shared/adapters/state.js";
import type { GameProfileFiles } from "../games/store.js";
import type { UiNode } from "../ui-tree.js";
import { AdapterService, type AdapterHands } from "./service.js";
import { AdapterStore } from "./store.js";
import type { LookArea } from "./watcher.js";

const RED = [200, 20, 20];
const BLUE = [20, 20, 200];
const GREEN = [20, 200, 20];
const PACKAGE = "com.example.game";

const ADAPTER = {
  package: PACKAGE,
  name: "Example",
  points: { card1: [0.3, 0.9], card2: [0.5, 0.9], left: [0.2, 0.5] },
  tables: { cost: { card1: 30, card2: 60 } },
  screens: {
    fight: {
      when: [{ area: [0, 0, 0.1, 0.1], color: RED }],
      values: { power: { read: "bar", area: [0.5, 0, 0.4, 0.1], color: RED } },
      actions: {
        play: {
          params: [
            { name: "slot", values: ["card1", "card2"] },
            { name: "place", values: ["left"] },
          ],
          do: [{ swipe: { from: "$slot", to: "$place" } }],
          expect: "power < 90",
        },
      },
    },
    shop: { when: [{ area: [0, 0, 0.1, 0.1], color: BLUE }], stop: true },
  },
  rules: [{ when: "power >= 80", do: "play card1 left", atMostEveryMs: 1000 }],
};

/** A game where power grows with time and every card costs 30. */
function setup() {
  let now = 0;
  const game = {
    mark: RED,
    power: 20,
    grows: 0.01,
    allowed: true,
    touches: [] as string[],
    touchTimes: [] as number[],
    app: PACKAGE,
    nodes: [] as UiNode[],
    afterTap: undefined as UiNode[] | undefined,
    ready: true,
    broken: false,
    lookCalls: 0,
    beforeLook: undefined as (() => Promise<void> | void) | undefined,
    beforeTap: undefined as ((at: readonly [number, number]) => Promise<void> | void) | undefined,
    exclusiveDepth: 0,
    maxExclusive: 0,
  };
  const files = new Map<string, string>();
  const shown: number[] = [];
  const frames = new Set<(at: number) => void>();
  let foregrounds = 0;
  const sleep = async (ms: number): Promise<void> => {
    now += ms;
    game.power = Math.min(100, game.power + ms * game.grows);
    await new Promise((resolve) => setImmediate(resolve));
  };
  const service = new AdapterService({
    store: new AdapterStore({
      list: () => [...files.keys()],
      read: (name) => files.get(name),
      write: (name, content) => void files.set(name, content),
      remove: (name) => void files.delete(name),
    } satisfies GameProfileFiles),
    now: () => now,
    sleep,
    foreground: async () => {
      foregrounds++;
      return game.app;
    },
    size: () => ({ width: 1000, height: 2000 }),
    elements: async () => ({ nodes: game.nodes, size: { width: 1000, height: 2000 } }),
    show: (watch) => void shown.push(watch.boxes.length),
    frames: (_serial, _display, listener) => {
      frames.add(listener);
      return () => void frames.delete(listener);
    },
    look: async (_serial, _display, areas: readonly LookArea[]) => {
      game.lookCalls++;
      if (game.broken) throw new Error("The screen is disconnected.");
      const snapshot = { mark: game.mark, power: game.power, ready: game.ready };
      if (game.beforeLook !== undefined) await game.beforeLook();
      return areas.map(({ area, width, height }): Crop => {
        const data = new Uint8Array(width * height * 4);
        for (let i = 0; i < width * height; i++) {
          const x = i % width;
          const color =
            area[0] === 0.5
              ? x * 100 < snapshot.power * width
                ? RED
                : GREEN
              : area[1] === 0.5
                ? snapshot.ready
                  ? RED
                  : GREEN
                : snapshot.mark;
          data.set([...color, 255], i * 4);
        }
        return { width, height, data };
      });
    },
  });
  const hands: AdapterHands = {
    check: () => {
      if (!game.allowed) throw new Error("Paused.");
    },
    exclusive: async (work) => {
      game.exclusiveDepth++;
      game.maxExclusive = Math.max(game.maxExclusive, game.exclusiveDepth);
      try {
        return await work();
      } finally {
        game.exclusiveDepth--;
      }
    },
    tap: async (at) => {
      if (game.beforeTap !== undefined) await game.beforeTap(at);
      game.touches.push(`tap ${at.join()}`);
      game.touchTimes.push(now);
      if (game.afterTap !== undefined) game.nodes = game.afterTap;
    },
    hold: async () => undefined,
    type: async (text, label) => void game.touches.push(`type ${text} (${label})`),
    key: async (key) => void game.touches.push(`key ${key}`),
    goTo: async (destination) => void game.touches.push(`go to ${destination}`),
    swipe: async (from, to, _ms, label) => {
      game.touches.push(`${from.join()} ${to.join()} ${label}`);
      game.touchTimes.push(now);
      game.power -= 30;
    },
  };
  const tick = async (times = 20): Promise<void> => {
    for (let i = 0; i < times; i++) await new Promise((resolve) => setImmediate(resolve));
  };
  const emitFrame = async (times = 10): Promise<void> => {
    for (const listener of frames) listener(now);
    await tick(times);
  };
  return {
    game,
    service,
    hands,
    shown,
    sleep,
    tick,
    emitFrame,
    files,
    time: () => now,
    asked: () => foregrounds,
    frameListeners: () => frames.size,
  };
}

describe("AdapterService", () => {
  it("plays each move the moment its condition is true and says what changed", async () => {
    const { game, service, hands } = setup();
    service.save(ADAPTER, "claude");
    const played = await service.play("S", "main", [{ do: "play card1 left", when: "power >= 60" }], 20_000, hands);
    expect(game.touches).toEqual(["0.3,0.9 0.2,0.5 Example: play card1 left"]);
    expect(played.moves[0]?.ok).toBe(true);
    expect(played.moves[0]?.changed[0]).toMatch(/^power 6\d to [34]\d$/);
    expect(played.state.screen).toBe("fight");
  });

  it("touches nothing when a later move has a mistake", async () => {
    const { game, service, hands } = setup();
    service.save(ADAPTER);
    await expect(service.play("S", "main", [{ do: "play card1 left" }, { do: "play card3 left" }], 5000, hands)).rejects.toThrow(
      /slot can be card1 or card2|slot can be card1, card2/,
    );
    expect(game.touches).toEqual([]);
  });

  it("answers from a running watch without asking the phone again", async () => {
    const { game, service, hands, asked, sleep } = setup();
    game.grows = 0;
    service.save(ADAPTER);
    const playing = service.play("S", "main", [{ do: "play card1 left", when: "power > 90" }], 20_000, hands);
    await sleep(0);
    for (let i = 0; i < 40; i++) await new Promise((resolve) => setImmediate(resolve));
    const before = asked();
    expect((await service.read("S", "main", 0, () => undefined)).values).toEqual({ power: 20 });
    expect(asked()).toBe(before);
    await playing;
  });

  it("gives up after the time is over, and does nothing on a stop screen", async () => {
    const { game, service, hands } = setup();
    game.grows = 0;
    service.save(ADAPTER);
    const late = await service.play("S", "main", [{ do: "play card1 left", when: "power > 90" }], 1000, hands);
    expect(late.moves).toEqual([{ do: "play card1 left", ok: false, problem: "Its condition didn't become true in time.", changed: [] }]);
    game.mark = BLUE;
    const shop = await service.play("S", "main", [{ do: "play card1 left" }], 1000, hands);
    expect(shop.moves[0]?.problem).toMatch(/everything stops/);
    expect(game.touches).toEqual([]);
  });

  it("stops at once when the agent is paused", async () => {
    const { game, service, hands } = setup();
    service.save(ADAPTER);
    game.allowed = false;
    await expect(service.play("S", "main", [{ do: "play card1 left" }], 5000, hands)).rejects.toThrow("Paused.");
    expect(game.touches).toEqual([]);
  });

  it("runs rules by itself until they end, one action at a time", async () => {
    const { game, service, hands, sleep } = setup();
    service.save(ADAPTER);
    const acted: AdapterMoveResult[] = [];
    let ended = 0;
    let over = false;
    await service.start("S", "main", undefined, hands, {
      ends: () => over,
      acted: (result) => void acted.push(result),
      ended: () => void ended++,
    });
    for (let i = 0; i < 400 && game.touches.length < 2; i++) await sleep(10);
    expect(game.touches.length).toBe(2);
    expect(acted[0]?.ok).toBe(true);
    game.mark = BLUE;
    game.power = 100;
    for (let i = 0; i < 100; i++) await sleep(10);
    expect(game.touches.length).toBe(2);
    over = true;
    for (let i = 0; i < 50 && ended === 0; i++) await sleep(10);
    expect(ended).toBe(1);
  });

  describe("fast rules", () => {
    const FAST = {
      ...ADAPTER,
      fast: true,
      rules: [{ when: "power >= 80", do: "play card1 left", atMostEveryMs: 50, wait: false }],
    };
    const RUNNER = {
      package: PACKAGE,
      name: "Runner",
      fast: true,
      points: { a: [0.1, 0.2], b: [0.2, 0.3] },
      screens: {
        fight: {
          when: [{ area: [0, 0, 0.1, 0.1], color: RED }],
          values: { go: { read: "color", area: [0, 0.5, 0.1, 0.1], color: RED, looks: 1 } },
          actions: {
            first: { do: [{ tap: "a" }], expect: "go == false" },
            second: { do: [{ tap: "b" }] },
          },
        },
      },
      rules: [],
    };
    const CRASH = {
      package: PACKAGE,
      name: "Runner",
      fast: true,
      points: { a: [0.1, 0.2] },
      screens: {
        run: {
          when: [{ area: [0, 0, 0.1, 0.1], color: RED }],
          values: { go: { read: "color", area: [0, 0.5, 0.1, 0.1], color: RED, looks: 1 } },
          actions: { first: { do: [{ tap: "a" }] } },
        },
        over: { when: [{ area: [0, 0, 0.1, 0.1], color: BLUE }], values: {}, actions: {} },
      },
      rules: [{ when: "go == true", do: "first", atMostEveryMs: 50, wait: false }],
    };

    it("records how long rule actions took, split into waiting, reading, deciding and sending", async () => {
      const fixture = setup();
      const { game, service, hands, sleep, emitFrame, tick } = fixture;
      game.grows = 0;
      service.save(FAST);
      game.beforeLook = async () => {
        await sleep(5);
      };
      const acted: AdapterMoveResult[] = [];
      let over = false;
      const started = await service.start("S", "main", undefined, hands, {
        ends: () => over,
        acted: (result) => void acted.push(result),
        ended: () => undefined,
      });
      game.power = 80;
      for (let i = 0; i < 20 && acted.length === 0; i++) {
        await sleep(20);
        await emitFrame();
      }
      expect(acted).toHaveLength(1);
      const reading = await service.read("S", "main", 0, () => undefined);
      const timing = reading.rules;
      expect(timing).toBeDefined();
      if (timing === undefined) throw new Error("no rule timing");
      expect(timing.count).toBe(1);
      expect(timing.readingMs).toBeGreaterThanOrEqual(5);
      expect(timing.waitingMs).toBeGreaterThanOrEqual(0);
      expect(timing.decidingMs).toBeGreaterThanOrEqual(0);
      expect(timing.sendingMs).toBeGreaterThanOrEqual(0);
      expect(timing.medianMs).toBeLessThanOrEqual(timing.slowestMs);
      expect(timing.medianMs).toBeGreaterThanOrEqual(timing.readingMs);
      started.stop();
      over = true;
      await tick();
    });

    it("does not wait for an effect when a rule says wait false, and allows atMostEveryMs 50", async () => {
      const { game, service, hands, sleep, emitFrame } = setup();
      game.grows = 0;
      service.save({
        ...RUNNER,
        rules: [
          { when: "go == true", do: "first", atMostEveryMs: 50, wait: false },
          { when: "go == true", do: "second", atMostEveryMs: 50, wait: false },
        ],
      });
      const acted: AdapterMoveResult[] = [];
      let over = false;
      const started = await service.start("S", "main", undefined, hands, {
        ends: () => over,
        acted: (result) => void acted.push(result),
        ended: () => undefined,
      });
      for (let i = 0; i < 30 && acted.length < 2; i++) {
        await sleep(20);
        await emitFrame();
      }
      expect(acted).toHaveLength(2);
      expect(acted.every((result) => result.ok)).toBe(true);
      expect(game.touches).toEqual(["tap 0.1,0.2", "tap 0.2,0.3"]);
      expect((game.touchTimes[1] ?? 0) - (game.touchTimes[0] ?? 0)).toBeLessThan(200);
      started.stop();
      over = true;
    });

    it("never lets two actions overlap on the touch screen", async () => {
      const { game, service, hands, sleep, emitFrame, tick } = setup();
      game.grows = 0;
      service.save({
        ...RUNNER,
        rules: [
          { when: "go == true", do: "first", atMostEveryMs: 50, wait: false },
          { when: "go == true", do: "second", atMostEveryMs: 50, wait: false },
        ],
      });
      let releaseTap: (() => void) | undefined;
      game.beforeTap = () =>
        new Promise<void>((resolve) => {
          releaseTap = resolve;
          game.beforeTap = undefined;
        });
      const acted: AdapterMoveResult[] = [];
      let over = false;
      const started = await service.start("S", "main", undefined, hands, {
        ends: () => over,
        acted: (result) => void acted.push(result),
        ended: () => undefined,
      });
      for (let i = 0; i < 30 && game.exclusiveDepth === 0; i++) {
        await sleep(20);
        await emitFrame();
      }
      expect(game.exclusiveDepth).toBe(1);
      for (let i = 0; i < 5; i++) {
        await sleep(20);
        await emitFrame();
      }
      expect(game.touches).toEqual([]);
      expect(game.maxExclusive).toBe(1);
      releaseTap?.();
      for (let i = 0; i < 30 && acted.length < 2; i++) {
        await sleep(20);
        await emitFrame();
      }
      await tick(20);
      expect(acted).toHaveLength(2);
      expect(game.maxExclusive).toBe(1);
      started.stop();
      over = true;
    });

    it("replays changed rules from memory after 60 seconds of thinking and forgets them after 15 minutes", async () => {
      const fixture = setup();
      const { game, service, hands, sleep, emitFrame, tick, files, time } = fixture;
      game.grows = 0;
      service.save({
        ...RUNNER,
        rules: [{ when: "go == false", do: "second", atMostEveryMs: 100, wait: false }],
      });
      const acted: AdapterMoveResult[] = [];
      let over = false;
      const started = await service.start("S", "main", undefined, hands, {
        ends: () => over,
        acted: (result) => void acted.push(result),
        ended: () => undefined,
      });
      for (let i = 0; i < 8; i++) {
        game.ready = i >= 4;
        await sleep(30);
        await emitFrame();
      }
      await tick(20);
      expect(acted.length).toBeGreaterThan(0);
      started.stop();
      await tick(20);
      const touches = [...game.touches];
      const stored = files.get(`${PACKAGE}.json`);
      await sleep(60_000);
      const changed = [{ when: "go == true", do: "first", atMostEveryMs: 100, wait: false }];
      const replay = service.replay("S", "main", undefined, changed, time());
      expect(replay.would.length).toBeGreaterThan(0);
      expect(replay.would[0]?.do).toBe("first");
      expect(replay.did.length).toBeGreaterThan(0);
      expect(replay.did[0]?.do).toBe("second");
      expect(replay.moments).toHaveLength(1);
      expect(replay.moments[0]?.secondsAgo).toBeGreaterThanOrEqual(60);
      expect(game.touches).toEqual(touches);
      expect(files.get(`${PACKAGE}.json`)).toBe(stored);
      await sleep(15 * 60_000);
      expect(service.replay("S", "main", undefined, undefined, time()).moments).toEqual([]);
      const fresh = setup();
      fresh.service.save(FAST);
      expect(fresh.service.replay("S", "main", undefined, undefined, 0).moments).toEqual([]);
    });

    it("keeps a crash as one moment with the screen that followed and drops it when access is lost", async () => {
      const { game, service, hands, sleep, emitFrame, tick, time } = setup();
      game.grows = 0;
      service.save(CRASH);
      const acted: AdapterMoveResult[] = [];
      const started = await service.start("S", "main", undefined, hands, {
        ends: () => false,
        acted: (result) => void acted.push(result),
        ended: () => undefined,
      });
      for (let i = 0; i < 20 && acted.length === 0; i++) {
        await sleep(20);
        await emitFrame();
      }
      expect(acted.length).toBeGreaterThan(0);
      game.mark = BLUE;
      for (let i = 0; i < 6; i++) {
        await sleep(20);
        await emitFrame();
      }
      await tick(20);
      const touches = [...game.touches];
      await sleep(60_000);
      const replay = service.replay("S", "main", undefined, undefined, time());
      expect(replay.moment).toBe(1);
      expect(replay.moments).toHaveLength(1);
      expect(replay.moments[0]).toMatchObject({ moment: 1, package: PACKAGE, screen: "run", followedBy: "over" });
      expect(replay.moments[0]?.secondsAgo).toBeGreaterThanOrEqual(60);
      expect(replay.did.length).toBeGreaterThan(0);
      expect(replay.would.length).toBeGreaterThan(0);
      expect(game.touches).toEqual(touches);
      expect(() => service.replay("S", "main", undefined, undefined, time(), 2)).toThrow(/1 moment/);
      service.forgetMoments("S", "main");
      expect(service.replay("S", "main", undefined, undefined, time()).moments).toEqual([]);
      started.stop();
    });

    it("keeps the last 5 moments per display and picks one by number", async () => {
      const { game, service, hands, sleep, emitFrame, tick, time } = setup();
      game.grows = 0;
      service.save(CRASH);
      const started = await service.start("S", "main", undefined, hands, {
        ends: () => false,
        acted: () => undefined,
        ended: () => undefined,
      });
      for (let round = 0; round < 6; round++) {
        game.mark = RED;
        game.ready = true;
        for (let i = 0; i < 6; i++) {
          await sleep(20);
          await emitFrame();
        }
        game.mark = BLUE;
        for (let i = 0; i < 6; i++) {
          await sleep(20);
          await emitFrame();
        }
      }
      await tick(20);
      const replay = service.replay("S", "main", undefined, undefined, time(), 1);
      expect(replay.moments).toHaveLength(5);
      expect(replay.moments.every((moment) => moment.screen === "run" && moment.followedBy === "over")).toBe(true);
      const second = service.replay("S", "main", undefined, undefined, time(), 2);
      expect(second.moment).toBe(2);
      expect(second.moments[1]?.moment).toBe(2);
      expect(() => service.replay("S", "main", undefined, undefined, time(), 6)).toThrow(/5 moments/);
      started.stop();
    });

    it("keeps only the newest 1,000 timings of a run", async () => {
      const { game, service, hands, sleep, emitFrame, time } = setup();
      game.grows = 0;
      service.save({
        package: PACKAGE,
        name: "Many",
        fast: true,
        screens: {
          fight: {
            when: [{ area: [0, 0, 0.1, 0.1], color: RED }],
            values: { ready: { read: "color", area: [0, 0.5, 0.1, 0.1], color: RED, looks: 1 } },
            actions: { tick: { do: [{ wait: 10 }] } },
          },
        },
        rules: [{ when: "ready == true", do: "tick", atMostEveryMs: 50, wait: false }],
      });
      let acted = 0;
      const started = await service.start("S", "main", undefined, hands, {
        ends: () => false,
        acted: () => void acted++,
        ended: () => undefined,
      });
      for (let i = 0; i < 4000 && acted < 1005; i++) {
        await sleep(20);
        await emitFrame(4);
      }
      expect(acted).toBeGreaterThanOrEqual(1005);
      const reading = await service.read("S", "main", 0, () => undefined);
      expect(reading.rules?.count).toBe(1000);
      started.stop();
      await sleep(0);
      expect(service.replay("S", "main", undefined, undefined, time()).moments.length).toBeGreaterThan(0);
    });

    it("keeps the last run timing for read_state until the next run starts", async () => {
      const { game, service, hands, sleep, emitFrame, tick } = setup();
      game.grows = 0;
      service.save(FAST);
      const acted: AdapterMoveResult[] = [];
      const started = await service.start("S", "main", undefined, hands, {
        ends: () => false,
        acted: (result) => void acted.push(result),
        ended: () => undefined,
      });
      game.power = 80;
      for (let i = 0; i < 20 && acted.length === 0; i++) {
        await sleep(20);
        await emitFrame();
      }
      expect(acted).toHaveLength(1);
      started.stop();
      await tick(30);
      const after = await service.read("S", "main", 0, () => undefined);
      expect(after.rules?.lastRun).toBe(true);
      expect(after.rules?.count).toBe(1);
      game.power = 20;
      const next = await service.start("S", "main", undefined, hands, {
        ends: () => false,
        acted: () => undefined,
        ended: () => undefined,
      });
      const running = await service.read("S", "main", 0, () => undefined);
      expect(running.rules?.lastRun).toBeUndefined();
      expect(running.rules?.count).toBe(0);
      next.stop();
    });

    it("ends rules in fast mode on pause, user touch, a stop screen, disconnect and after its time", async () => {
      // Pause.
      {
        const { game, service, hands, sleep, emitFrame, tick } = setup();
        game.grows = 0;
        service.save(FAST);
        let over = false;
        let ended = 0;
        await service.start("S", "main", undefined, hands, {
          ends: () => over || !game.allowed,
          acted: () => undefined,
          ended: () => void ended++,
        });
        for (let i = 0; i < 4; i++) {
          await sleep(20);
          await emitFrame();
        }
        await tick(20);
        game.power = 80;
        game.allowed = false;
        await sleep(20);
        await emitFrame();
        expect(ended).toBe(1);
        expect(game.touches).toEqual([]);
      }
      // User touch.
      {
        const { game, service, hands, sleep, emitFrame } = setup();
        game.grows = 0;
        service.save(FAST);
        let touched = false;
        let ended = 0;
        const started = await service.start("S", "main", undefined, hands, {
          ends: () => touched,
          acted: () => undefined,
          ended: () => void ended++,
        });
        for (let i = 0; i < 4; i++) {
          await sleep(20);
          await emitFrame();
        }
        game.power = 80;
        touched = true;
        await sleep(20);
        await emitFrame();
        expect(ended).toBe(1);
        expect(game.touches).toEqual([]);
        started.stop();
      }
      // Stop screen.
      {
        const { game, service, hands, sleep, emitFrame } = setup();
        game.grows = 0;
        service.save(FAST);
        let ended = 0;
        const started = await service.start("S", "main", undefined, hands, {
          ends: () => false,
          acted: () => undefined,
          ended: () => void ended++,
        });
        for (let i = 0; i < 3; i++) {
          await sleep(20);
          await emitFrame();
        }
        game.mark = BLUE;
        game.power = 80;
        for (let i = 0; i < 8 && ended === 0; i++) {
          await sleep(20);
          await emitFrame();
        }
        expect(ended).toBe(1);
        expect(game.touches).toEqual([]);
        started.stop();
      }
      // Disconnect.
      {
        const { game, service, hands, sleep, emitFrame } = setup();
        game.grows = 0;
        service.save(FAST);
        let ended = 0;
        const started = await service.start("S", "main", undefined, hands, {
          ends: () => false,
          acted: () => undefined,
          ended: () => void ended++,
        });
        for (let i = 0; i < 3; i++) {
          await sleep(20);
          await emitFrame();
        }
        game.broken = true;
        for (let i = 0; i < 10 && ended === 0; i++) {
          await sleep(20);
          await emitFrame();
        }
        expect(ended).toBe(1);
        expect(game.touches).toEqual([]);
        started.stop();
      }
      // Time.
      {
        const { game, service, hands, sleep, emitFrame, time } = setup();
        game.grows = 0;
        service.save(FAST);
        const deadline = time() + 50;
        let ended = 0;
        const started = await service.start("S", "main", undefined, hands, {
          ends: () => time() >= deadline,
          acted: () => undefined,
          ended: () => void ended++,
        });
        for (let i = 0; i < 3; i++) {
          await sleep(20);
          await emitFrame();
        }
        game.power = 80;
        await sleep(60);
        await emitFrame();
        expect(ended).toBe(1);
        expect(game.touches).toEqual([]);
        started.stop();
      }
    });
  });

  it("keeps what was taught when the adapter is saved again", async () => {
    const { service } = setup();
    service.save(ADAPTER);
    expect(await service.teach("S", "main", { package: PACKAGE, set: "marks", area: [0, 0, 0.1, 0.1], label: "flag" })).toEqual(["flag"]);
    expect(service.save({ ...ADAPTER, notes: "Changed." }).learned).toEqual({ marks: ["flag"] });
    await expect(service.teach("S", "main", { package: PACKAGE, set: "marks", area: [0, 0, 0.1, 0.1], text: "4" })).rejects.toThrow(
      /holds pictures/,
    );
  });

  describe("in a normal app", () => {
    const element = (id: string, text: string, top: number): UiNode => ({
      text,
      description: "",
      resourceId: `${PACKAGE}:id/${id}`,
      className: "android.widget.TextView",
      packageName: PACKAGE,
      clickable: true,
      scrollable: false,
      focused: false,
      checked: undefined,
      enabled: true,
      visibleToUser: true,
      bounds: { left: 400, top, right: 600, bottom: top + 200 },
    });
    const NOTES = {
      package: PACKAGE,
      name: "Notes",
      screens: {
        list: {
          when: [{ element: { id: "count" } }],
          values: { count: { read: "element", element: { id: "count" } } },
          actions: {
            add: {
              params: [{ name: "title" }],
              do: [{ tap: { element: { text: "New note" } } }, { tap: { element: { id: "title" } } }, { type: "$title" }, { key: "back" }],
            },
          },
        },
      },
    };

    it("reads elements and replays a routine with free text, which stays out of what is shown", async () => {
      const { game, service, hands } = setup();
      service.save(NOTES);
      game.nodes = [element("count", "12", 0), element("fab", "New note", 1800)];
      game.afterTap = [element("count", "12", 0), element("title", "", 400)];
      const played = await service.play("S", "main", [{ do: 'add "Call Anna, \\"soon\\""' }], 5000, hands);
      expect(game.touches).toEqual(["tap 0.5,0.95", "tap 0.5,0.25", 'type Call Anna, "soon" (Notes: add (title))', "key back"]);
      expect(played.moves).toMatchObject([{ do: "add (title)", ok: true }]);
      expect(played.state.values).toEqual({ count: 12 });
    });

    it("asks only about the step that no longer fits", async () => {
      const { game, service, hands } = setup();
      service.save(NOTES);
      game.nodes = [element("count", "12", 0), element("fab", "New note", 1800)];
      const played = await service.play("S", "main", [{ do: "add milk" }], 5000, hands);
      expect(played.moves[0]?.problem).toMatch(/^Step 2 of 4 .*isn't on the screen/);
      expect(game.touches).toEqual(["tap 0.5,0.95"]);
    });

    it("finds a parameter that doesn't exist when saving", () => {
      const wrong = structuredClone(NOTES);
      wrong.screens.list.actions.add.do = [{ type: "$name" } as never];
      expect(() => setup().service.save(wrong)).toThrow(/\$name is not a parameter of add/);
    });
  });

  it("refuses to learn one look under two names, unless told to replace the old one", async () => {
    const { game, service } = setup();
    service.save(ADAPTER);
    const mark = { package: PACKAGE, set: "marks", area: [0, 0, 0.1, 0.1] as [number, number, number, number] };
    await service.teach("S", "main", { ...mark, label: "sword" });
    await expect(service.teach("S", "main", { ...mark, label: "shield" })).rejects.toThrow(/looks the same as sword/);
    expect(await service.teach("S", "main", { ...mark, label: "shield", replace: true })).toEqual(["shield"]);
    game.mark = BLUE;
    expect(await service.teach("S", "main", { ...mark, label: "sword" })).toEqual(["shield", "sword"]);
  });

  it("keeps what was learned out of the text to edit, but in the export", async () => {
    const { service } = setup();
    service.save(ADAPTER);
    await service.teach("S", "main", { package: PACKAGE, set: "marks", area: [0, 0, 0.1, 0.1], label: "flag" });
    const text = service.text(PACKAGE, false) ?? "";
    expect(text).not.toContain("flag");
    expect(service.text(PACKAGE, true)).toContain("flag");
    expect(service.saveText(text).learned).toEqual({ marks: ["flag"] });
    expect(() => service.saveText("{")).toThrow(/isn't valid JSON/);
  });

  it("shows the watched boxes and takes them away again", async () => {
    const { service, shown, sleep } = setup();
    service.save(ADAPTER);
    await service.read("S", "main", 0, () => undefined);
    for (let i = 0; i < 10; i++) await sleep(100);
    expect(Math.max(...shown)).toBe(1);
    expect(shown.at(-1)).toBe(0);
  });

  it("says what to do when an app has no adapter", async () => {
    const { game, service } = setup();
    game.app = "com.example.other";
    await expect(service.read("S", "main", 0, () => undefined)).rejects.toThrow(/no adapter for com.example.other yet/);
  });
});
