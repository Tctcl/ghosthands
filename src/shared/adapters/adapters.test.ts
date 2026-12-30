import { describe, expect, it } from "vitest";
import { evaluate, parseExpression, type AdapterValue } from "./expression.js";
import { learnShapes, pictureCells, readBar, readColor, readPicture, readShapes, sameCrop, textValue, type Crop, sameLook } from "./readers.js";
import { ADAPTER_GUIDE, RUNNER_EXAMPLE } from "./guide.js";
import { adapterSchema, cropSize, parseCall } from "./schema.js";
import { describeRuleTiming } from "./state.js";

const values: Record<string, AdapterValue | undefined> = { elixir: 5, card1: "giant", tower: undefined, ready: true };
const scope = {
  value: (name: string) => values[name],
  table: (name: string, key: string) => (name === "cost" ? { giant: 5, archers: 3 }[key] : undefined),
};
const run = (source: string) => evaluate(parseExpression(source), scope);

describe("textValue", () => {
  it("turns numbers and clocks into numbers and keeps other text", () => {
    expect([textValue("560"), textValue("2:45"), textValue("Level 3"), textValue("")]).toEqual([560, 165, "Level 3", undefined]);
  });

  it("with a range, reads letters that look like digits and refuses the rest", () => {
    const range = [0, 10] as const;
    expect([textValue("o", range), textValue("lO", range), textValue("11", range), textValue("Max", range)]).toEqual([0, 10, undefined, undefined]);
  });
});

describe("sameCrop", () => {
  it("ignores the flicker of video but sees a small change", () => {
    const crop = (change: (data: Uint8Array) => void): Crop => {
      const data = new Uint8Array(400).fill(100);
      change(data);
      return { width: 10, height: 10, data };
    };
    const still = crop(() => undefined);
    expect(sameCrop(still, crop((data) => data.fill(108)))).toBe(true);
    expect(sameCrop(still, crop((data) => data.fill(255, 0, 20)))).toBe(false);
  });
});

describe("conditions", () => {
  it("compares, adds and looks things up", () => {
    expect(run("elixir >= 5")).toBe(true);
    expect(run("elixir >= cost[card1] and card1 == 'giant'")).toBe(true);
    expect(run("elixir - 1 >= cost[card1]")).toBe(false);
    expect(run("not ready or (elixir > 3 and elixir < 6)")).toBe(true);
  });

  it("is never true because of something it couldn't read", () => {
    expect(run("tower < 300")).toBeUndefined();
    expect(run("not (tower < 300)")).toBeUndefined();
    expect(run("tower != 300")).toBeUndefined();
    expect(run("tower < 300 or elixir == 5")).toBe(true);
    expect(run("tower < 300 and elixir == 4")).toBe(false);
    expect(run("elixir >= cost['golem']")).toBeUndefined();
  });

  it("says what is wrong with a condition", () => {
    expect(() => parseExpression("elixir >=")).toThrow(/ends too early/);
    expect(() => parseExpression("elixir > 3 card1")).toThrow(/"card1"/);
    expect(() => parseExpression("process.exit()")).toThrow(/unexpected/);
    expect(() => parseExpression("(elixir > 3")).toThrow(/missing "\)"/);
    expect(() => parseExpression("(".repeat(50))).toThrow(/too deeply/);
  });
});

const FONT: Readonly<Record<string, readonly string[]>> = {
  "0": ["#####", "#   #", "#   #", "#   #", "#   #", "#   #", "#####"],
  ":": ["     ", "     ", " ##  ", " ##  ", "     ", " ##  ", " ##  "],
  "4": ["#  # ", "#  # ", "#  # ", "#####", "   # ", "   # ", "   # "],
  "7": ["#####", "   ##", "   # ", "  ## ", "  #  ", "  #  ", "  #  "],
};

/** Draws digits like a game does: light on colour, at any size. */
function draw(text: string, scale: number, top: number, height: number, left = 8): Crop {
  const width = left * 2 + text.length * 7 * scale;
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) data.set([90, 160, 60, 255], i * 4);
  [...text].forEach((letter, index) => {
    FONT[letter]?.forEach((row, y) => {
      [...row].forEach((dot, x) => {
        if (dot === " ") return;
        for (let dy = 0; dy < scale; dy++) {
          for (let dx = 0; dx < scale; dx++) {
            const at = ((top + y * scale + dy) * width + left + (index * 7 + x) * scale + dx) * 4;
            data.set([255, 250, 252, 255], at);
          }
        }
      });
    });
  });
  return { width, height, data };
}

describe("reading digits", () => {
  const known = learnShapes(draw("470", 6, 10, 64), "470");

  it("reads digits it learned, also at another size", () => {
    expect(readShapes(draw("7040", 6, 10, 64), known)).toBe("7040");
    expect(readShapes(draw("04", 5, 14, 64), known)).toBe("04");
  });

  it("reads a clock without learning its colon", () => {
    expect(readShapes(draw("7:40", 6, 10, 64), known)).toBe("7:40");
    expect(readShapes(draw(":40", 6, 10, 64), known)).toBe("40");
    expect(learnShapes(draw("7:40", 6, 10, 64), "7:40").map((shape) => shape.label)).toEqual(["7", "4", "0"]);
  });

  it("is unsure about a cut or unknown digit, and finds nothing in an empty box", () => {
    expect(readShapes(draw("70", 6, 0, 42), known)).toBeUndefined();
    expect(readShapes(draw("70", 6, 10, 64), known.filter((shape) => shape.label === "7"))).toBeUndefined();
    expect(readShapes(draw("", 6, 10, 64), known)).toBe("");
  });

  it("refuses to learn when the box doesn't match the text", () => {
    expect(() => learnShapes(draw("47", 6, 10, 64), "470")).toThrow(/2 separate letters, but the text has 3/);
  });
});

function flat(width: number, height: number, color: (x: number, y: number) => readonly [number, number, number]): Crop {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set([...color(x, y), 255], (y * width + x) * 4);
  return { width, height, data };
}

describe("pictures, colours and bars", () => {
  const giant = flat(32, 32, (x, y) => (y < 16 ? [220, 150, 90] : x < 16 ? [60, 40, 30] : [120, 90, 60]));
  const archers = flat(32, 32, (x) => (x < 16 ? [230, 80, 160] : [90, 200, 90]));
  const known = [
    { label: "giant", cells: pictureCells(giant) },
    { label: "archers", cells: pictureCells(archers) },
  ];

  it("knows a card again when it is darkened, and not a different one", () => {
    const dim = flat(32, 32, (x, y) => (y < 16 ? [180, 110, 50] : x < 16 ? [20, 5, 0] : [80, 50, 20]));
    expect(readPicture(dim, known)).toBe("giant");
    expect(readPicture(archers, known)).toBe("archers");
    expect(readPicture(flat(32, 32, (_x, y) => (y % 8 < 4 ? [20, 20, 240] : [250, 250, 20])), known)).toBeUndefined();
  });

  it("reads a colour and how full a bar is", () => {
    expect(readColor(flat(6, 6, () => [200, 60, 220]), [210, 60, 210], 30)).toBe(true);
    expect(readColor(flat(6, 6, () => [20, 60, 220]), [210, 60, 210], 30)).toBe(false);
    expect(readBar(flat(100, 5, (x) => (x < 40 ? [200, 60, 220] : [0, 0, 60])), [200, 60, 220], 30, false)).toBe(40);
    expect(readBar(flat(5, 100, (_x, y) => (y >= 75 ? [200, 60, 220] : [0, 0, 60])), [200, 60, 220], 30, true)).toBe(25);
  });
});

const ADAPTER = {
  package: "com.example.game",
  name: "Example",
  points: { card1: [0.3, 0.9], left: [0.2, 0.5] },
  screens: {
    fight: {
      when: [{ area: [0, 0, 0.1, 0.1], color: [1, 2, 3] }],
      values: { elixir: { read: "shapes", area: [0.2, 0.9, 0.1, 0.05], set: "digits" } },
      actions: {
        play: {
          params: [
            { name: "slot", values: ["card1"] },
            { name: "place", values: ["left"] },
          ],
          needs: "elixir > 2",
          do: [{ swipe: { from: "$slot", to: "$place" } }],
        },
      },
    },
  },
  rules: [{ when: "elixir == 10", do: "play card1 left" }],
};

describe("adapters", () => {
  it("accepts a complete adapter and fills in defaults", () => {
    const adapter = adapterSchema.parse(ADAPTER);
    expect(adapter.rules[0]?.atMostEveryMs).toBe(1000);
    expect(parseCall(adapter, "play card1 left")).toEqual({
      action: "play",
      params: { slot: "card1", place: "left" },
      screens: ["fight"],
      shown: "play card1 left",
    });
    expect(() => parseCall(adapter, "play card1 right")).toThrow(/place can be left, not right/);
    expect(() => parseCall(adapter, "attack")).toThrow(/Use one of: play/);
  });

  it("finds mistakes before anything runs", () => {
    const messages = (change: object): string =>
      (adapterSchema.safeParse({ ...ADAPTER, ...change }).error?.issues ?? []).map((issue) => issue.message).join("; ");
    expect(messages({ points: { card1: [0.3, 0.9] } })).toMatch(/no point named left/);
    expect(messages({ rules: [{ when: "mana == 10", do: "play card1 left" }] })).toMatch(/no value named mana/);
    expect(messages({ rules: [{ when: "elixir == 10", do: "buy gems" }] })).toMatch(/no action named buy/);
    expect(messages({ rules: [{ when: "elixir ==", do: "play card1 left" }] })).toMatch(/ends too early/);
  });

  it("asks for text boxes at one height, whatever the video size", () => {
    const area = [0.1, 0.1, 0.2, 0.02] as [number, number, number, number];
    expect(cropSize("shapes", area, { width: 1080, height: 2340 })).toEqual(cropSize("shapes", area, { width: 540, height: 1170 }));
  });

  it("accepts fast, looks 1 on colours and pictures, and wait false down to 50 ms", () => {
    const parsed = adapterSchema.parse({
      ...ADAPTER,
      fast: true,
      screens: {
        fight: {
          ...ADAPTER.screens.fight,
          values: {
            ...ADAPTER.screens.fight.values,
            ready: { read: "color", area: [0, 0, 0.1, 0.1], color: [1, 2, 3], looks: 1 },
            card: { read: "picture", area: [0, 0, 0.1, 0.1], set: "cards", looks: 1 },
            plain: { read: "color", area: [0, 0, 0.1, 0.1], color: [1, 2, 3] },
          },
        },
      },
      rules: [{ when: "elixir == 10", do: "play card1 left", atMostEveryMs: 50, wait: false }],
    });
    expect(parsed.fast).toBe(true);
    expect(parsed.rules[0]?.wait).toBe(false);
    const fight = parsed.screens["fight"];
    if (fight === undefined) throw new Error("fight screen missing");
    const ready = fight.values["ready"];
    const card = fight.values["card"];
    const plain = fight.values["plain"];
    expect(ready?.read === "color" ? ready.looks : undefined).toBe(1);
    expect(card?.read === "picture" ? card.looks : undefined).toBe(1);
    expect(plain?.read === "color" ? plain.looks : undefined).toBe(2);
    expect(adapterSchema.parse(ADAPTER).fast).toBe(false);
    expect(adapterSchema.parse(ADAPTER).rules[0]?.wait).toBe(true);
    expect(() => adapterSchema.parse({ ...ADAPTER, rules: [{ when: "elixir == 10", do: "play card1 left", atMostEveryMs: 50 }] })).toThrow(
      /at least 200 unless wait is false/,
    );
    expect(() => adapterSchema.parse({ ...ADAPTER, rules: [{ when: "elixir == 10", do: "play card1 left", atMostEveryMs: 49, wait: false }] })).toThrow(
      /atMostEveryMs|50/,
    );
    expect(() =>
      adapterSchema.parse({
        ...ADAPTER,
        screens: { fight: { ...ADAPTER.screens.fight, values: { bad: { read: "bar", area: [0, 0, 0.1, 0.1], color: [1, 2, 3], looks: 1 } } } },
      }),
    ).toThrow(/looks|Unrecognized/);
  });

  it("says the middle and slowest time of running rules in one short line", () => {
    const line = describeRuleTiming({
      count: 3,
      medianMs: 42,
      slowestMs: 71,
      waitingMs: 5,
      readingMs: 12,
      decidingMs: 2,
      sendingMs: 23,
    });
    expect(line).toBe("Rules: median 42 ms (wait 5, read 12, decide 2, send 23), slowest 71 ms");
    expect(describeRuleTiming({ count: 0, medianMs: 0, slowestMs: 0, waitingMs: 0, readingMs: 0, decidingMs: 0, sendingMs: 0 })).toBe(
      "Rules: no action yet.",
    );
    expect(
      describeRuleTiming({
        count: 1,
        medianMs: 42,
        slowestMs: 42,
        waitingMs: 5,
        readingMs: 12,
        decidingMs: 2,
        sendingMs: 23,
        lastRun: true,
      }),
    ).toBe("Last run: median 42 ms (wait 5, read 12, decide 2, send 23), slowest 42 ms");
  });

  it("has a valid three-lane runner game as its example", () => {
    const runner = adapterSchema.parse(JSON.parse(RUNNER_EXAMPLE));
    expect(runner.fast).toBe(true);
    expect(Object.keys(runner.screens["run"]?.values ?? {})).toEqual(["laneLeft", "laneCenter", "laneRight"]);
    expect(Object.keys(runner.screens["run"]?.actions ?? {})).toEqual(["left", "right", "jump"]);
    expect(runner.rules.map((rule) => rule.do)).toContain("jump");
    expect(runner.rules.map((rule) => rule.do)).toContain("left");
    expect(runner.rules.map((rule) => rule.do)).toContain("right");
    expect(runner.rules.every((rule) => rule.wait === false)).toBe(true);
    expect(ADAPTER_GUIDE).toContain(RUNNER_EXAMPLE);
    expect(ADAPTER_GUIDE).toContain("rules_replay");
  });
});

describe("sameLook", () => {
  const shape = (label: string, cells: string) => ({ label, ratio: 0.6, cells });
  const SIX = "f0".repeat(96);
  /** The same cells, with a share of them turned over. */
  const changed = (share: number): string => [...SIX].map((cell, i) => (i < SIX.length * share ? (cell === "f" ? "0" : "f") : cell)).join("");

  it("knows a digit again when it is drawn a little differently elsewhere", () => {
    expect(sameLook(shape("2", changed(0.07)), shape("6", SIX))).toBe(true);
    expect(sameLook(shape("4", changed(0.09)), shape("5", SIX))).toBe(true);
  });

  it("keeps similar but different digits apart", () => {
    expect(sameLook(shape("3", changed(0.122)), shape("8", SIX))).toBe(false);
  });
});
