import { describe, expect, it } from "vitest";
import { pictureCells, type Crop } from "../../shared/adapters/readers.js";
import { adapterSchema } from "../../shared/adapters/schema.js";
import {
  KEEP_MS,
  MAX_MOMENT_AGE_MS,
  RuleHistory,
  keepMoments,
  momentFromHistory,
  replayRules,
  type HistorySnapshot,
  type RuleMoment,
} from "./replay.js";
import type { AdapterSample } from "./watcher.js";

const RED = [200, 20, 20] as const;
const BLUE = [20, 20, 200] as const;
const readyArea = [0, 0.5, 0.1, 0.1] as [number, number, number, number];
const cardArea = [0, 0.4, 0.1, 0.1] as [number, number, number, number];

function flat(width: number, height: number, color: readonly [number, number, number]): Crop {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) data.set([...color, 255], i * 4);
  return { width, height, data };
}

const redPicture = flat(32, 32, RED);
const ADAPTER = adapterSchema.parse({
  package: "com.example.game",
  name: "Example",
  points: { jump: [0.5, 0.5] },
  sets: { cards: { kind: "pictures", items: [{ label: "red", cells: pictureCells(redPicture) }] } },
  screens: {
    fight: {
      when: [{ area: [0, 0, 0.1, 0.1], color: RED }],
      values: {
        ready: { read: "color", area: readyArea, color: RED },
        card: { read: "picture", area: cardArea, set: "cards" },
      },
      actions: { go: { do: [{ tap: "jump" }] } },
    },
    shop: {
      when: [{ area: [0, 0, 0.1, 0.1], color: BLUE }],
      stop: true,
      values: {
        ready: { read: "color", area: readyArea, color: RED },
        card: { read: "picture", area: cardArea, set: "cards" },
      },
      actions: { go: { do: [{ tap: "jump" }] } },
    },
  },
});

function sample(at: number, screen: string, ready = false, card = "blue"): AdapterSample {
  return {
    at,
    frameAt: at - 4,
    lookStartedAt: at - 5,
    screen,
    stop: false,
    values: { ready, card },
    boxes: {
      ready: { area: readyArea, crop: flat(6, 6, RED) },
      card: { area: cardArea, crop: redPicture },
    },
    size: { width: 1000, height: 2000 },
  };
}

function snapshot(at: number, samples: readonly AdapterSample[], actions: HistorySnapshot["actions"] = []): HistorySnapshot {
  return { samples, actions, seconds: 5, looks: samples.length };
}

describe("replayRules", () => {
  it("reads changed colours and pictures from the kept box pictures and says what and when", () => {
    const replay = replayRules(
      ADAPTER,
      [{ when: "ready == true and card == 'red'", do: "go", atMostEveryMs: 100, wait: false }],
      snapshot(2000, [sample(1000, "fight")], [
        { at: 1050, ruleIndex: 0, when: "old condition", do: "old action", screen: "fight" },
      ]),
      2000,
    );
    expect(replay.would).toEqual([{ secondsAgo: 1, do: "go", rule: "ready == true and card == 'red'", screen: "fight" }]);
    expect(replay.did).toEqual([{ secondsAgo: 1, do: "old action", rule: "old condition", screen: "fight" }]);
  });

  it("never acts on a screen marked stop", () => {
    const replay = replayRules(
      ADAPTER,
      [{ when: "ready == true", do: "go", atMostEveryMs: 50, wait: false }],
      snapshot(
        2000,
        [sample(1000, "fight"), sample(1100, "shop"), sample(1200, "fight")],
        [{ at: 1000, ruleIndex: 0, when: "x", do: "go", screen: "shop" }],
      ),
      2000,
    );
    expect(replay.would.map((action) => action.screen)).toEqual(["fight", "fight"]);
    expect(replay.did).toEqual([]);
  });

  it("keeps the last 5 s counted from the newest look, not the wall clock", () => {
    const history = new RuleHistory();
    history.rememberSample(sample(1000, "fight"));
    history.rememberSample(sample(4000, "fight"));
    history.rememberSample(sample(7000, "fight"));
    history.rememberAction({ at: 1000, ruleIndex: 0, when: "old", do: "old", screen: "fight" });
    history.rememberAction({ at: 6500, ruleIndex: 0, when: "new", do: "new", screen: "fight" });
    expect(history.newestAt).toBe(7000);
    const kept = history.snapshot();
    expect(kept.samples.map((entry) => entry.at)).toEqual([4000, 7000]);
    expect(kept.actions.map((entry) => entry.do)).toEqual(["new"]);
    expect(kept.seconds).toBe(3);
    expect(kept.looks).toBe(2);
    expect(KEEP_MS).toBe(5000);
    // The same history still replays after a minute of thinking.
    expect(history.snapshot().looks).toBe(2);
  });

  it("seals a moment with the screen that followed", () => {
    const history = new RuleHistory();
    history.rememberSample(sample(1000, "fight"));
    const moment = momentFromHistory(history, "com.example.game", "fight", "over");
    expect(moment).toMatchObject({ screen: "fight", followedBy: "over", endAt: 1000, looks: 1 });
    expect(moment?.bytes).toBeGreaterThan(0);
  });

  it("keeps at most five moments, 40 MB together and 15 minutes", () => {
    const moment = (endAt: number, bytes: number): RuleMoment => ({
      package: "com.example.game",
      screen: "fight",
      followedBy: "over",
      endAt,
      samples: [],
      actions: [],
      seconds: 5,
      looks: 1,
      bytes,
    });
    const now = 1_000_000;
    expect(keepMoments([1, 2, 3, 4, 5, 6].map((index) => moment(now - index * 100, 1)), now).map((entry) => entry.endAt)).toEqual([
      now - 100,
      now - 200,
      now - 300,
      now - 400,
      now - 500,
    ]);
    expect(keepMoments([moment(now, 15_000_000), moment(now - 1, 15_000_000), moment(now - 2, 15_000_000)], now)).toHaveLength(2);
    expect(keepMoments([moment(now, 41 * 1024 * 1024)], now)).toEqual([]);
    expect(keepMoments([moment(now - MAX_MOMENT_AGE_MS - 1, 1), moment(now - MAX_MOMENT_AGE_MS, 1)], now)).toHaveLength(1);
  });

  it("does not wait for an effect when wait is false", () => {
    const samples = [sample(1000, "fight"), sample(1020, "fight")];
    const fast = replayRules(
      ADAPTER,
      [
        { when: "ready == true", do: "go", atMostEveryMs: 50, wait: false },
        { when: "ready == true", do: "go", atMostEveryMs: 50, wait: false },
      ],
      snapshot(2000, samples),
      2000,
    );
    const slow = replayRules(
      ADAPTER,
      [
        { when: "ready == true", do: "go", atMostEveryMs: 50, wait: true },
        { when: "ready == true", do: "go", atMostEveryMs: 50, wait: true },
      ],
      snapshot(2000, samples),
      2000,
    );
    expect(fast.would).toHaveLength(2);
    expect(slow.would).toHaveLength(1);
  });
});
