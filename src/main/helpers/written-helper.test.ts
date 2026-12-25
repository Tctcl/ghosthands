import { Script, createContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import type { HelperCard } from "../../shared/helpers.js";
import type { AdapterHands } from "../adapters/service.js";
import type { GameProfileFiles } from "../games/store.js";
import type { UiNode } from "../ui-tree.js";
import { HelperStore } from "./helper-store.js";
import type { HelperRoom } from "./locked-room.js";
import { HelperManager } from "./manager.js";
import { ScriptHelper } from "./written-helper.js";

const APP = "com.example.counter";
const CODE = `function read(input) {
  const count = input.elements.find((item) => item.id === "count");
  if (!count) return null;
  return {
    screen: "counter",
    values: { count: Number(count.text), seen: (input.memory || 0) + 1 },
    actions: ["add"],
    card: { facts: [{ name: "Count", value: count.text }], grid: [["a", 1]] },
    memory: (input.memory || 0) + 1,
  };
}
function act(input, action) {
  if (action !== "add") return { refuse: "Only add works." };
  return { steps: [{ tap: input.elements.find((item) => item.id === "plus").center }, { wait: 10 }] };
}`;
const source = { package: APP, name: "Counter", about: "Reads the counter and adds one.", code: CODE };

function memoryFiles() {
  const kept = new Map<string, string>();
  const files: GameProfileFiles = {
    list: () => [...kept.keys()],
    read: (name) => kept.get(name),
    write: (name, content) => void kept.set(name, content),
    remove: (name) => void kept.delete(name),
  };
  return { kept, files };
}

/** Stands in for the locked-down place: the same questions and answers, without its walls. */
const room = (): HelperRoom & { readonly inputs: string[] } => {
  const inputs: string[] = [];
  return {
    inputs,
    run: async (code, call, input) => {
      inputs.push(input);
      const context = createContext({ input });
      try {
        return String(new Script(`${code}\n{ const i = JSON.parse(input); JSON.stringify({ result: (${call === "read" ? "read(i)" : "act(i, i.action)"}) ?? null }) }`).runInContext(context));
      } catch (error) {
        return JSON.stringify({ error: (error as { message: string }).message });
      }
    },
    close: () => undefined,
  };
};

const node = (part: Partial<UiNode>): UiNode => ({
  text: "", description: "", resourceId: "", className: "android.widget.TextView", packageName: APP, clickable: false, scrollable: false,
  focused: false, checked: undefined, enabled: true, visibleToUser: true, bounds: { left: 0, top: 0, right: 100, bottom: 100 }, ...part,
});

function setup(code = CODE) {
  const { files } = memoryFiles();
  const store = new HelperStore(files);
  const { helper } = store.propose({ ...source, code }, "claude", "2026-12-25");
  let count = 1;
  let shown = true;
  const cards: Pick<HelperCard, "status" | "message" | "facts" | "grid">[] = [];
  const place = room();
  const script = new ScriptHelper(helper, place, {
    now: () => 0,
    sleep: async () => undefined,
    look: async () => [],
    screen: async () => ({
      size: { width: 1000, height: 2000 },
      nodes: [
        ...(shown ? [node({ resourceId: `${APP}:id/count`, text: String(count) })] : []),
        node({ resourceId: `${APP}:id/plus`, bounds: { left: 400, top: 1000, right: 600, bottom: 1200 } }),
        node({ packageName: "com.android.systemui", text: "Private message" }),
      ],
    }),
    show: (card) => cards.push(card),
  });
  const tap = vi.fn<AdapterHands["tap"]>(async () => void count++);
  const hands: AdapterHands = {
    check: vi.fn<() => void>(),
    exclusive: (work) => work(),
    tap,
    hold: vi.fn<AdapterHands["hold"]>(),
    swipe: vi.fn<AdapterHands["swipe"]>(),
    type: vi.fn<AdapterHands["type"]>(),
    key: vi.fn<AdapterHands["key"]>(),
    goTo: vi.fn<AdapterHands["goTo"]>(),
  };
  return { script, place, cards, hands, tap, hide: () => (shown = false) };
}

describe("a written helper", () => {
  it("reads its own app, remembers and shows what it read", async () => {
    const { script, place, cards } = setup();
    await script.read(() => undefined);
    const state = await script.read(() => undefined);
    expect(state).toMatchObject({ package: APP, screen: "counter", values: { count: 1, seen: 2 }, actions: ["add"] });
    expect(place.inputs.join()).not.toContain("Private message");
    expect(cards.at(-1)).toMatchObject({ status: "ready", facts: [{ name: "Count", value: "1" }], grid: [["a", "1"]] });
  });

  it("acts through the agent's hands and tells what changed", async () => {
    const { script, hands, tap } = setup();
    const played = await script.play([{ do: "add" }, { do: "add", when: "count == 2" }], 5000, hands);
    expect(tap).toHaveBeenCalledWith([0.5, 0.55], "Counter: add");
    expect(played.moves.map(({ ok }) => ok)).toEqual([true, true]);
    expect(played.moves[0]?.changed).toContain("count 1 to 2");
    expect(played.state.values["count"]).toBe(3);
  });

  it("stops when it refuses, doesn't know the screen or only the user may go on", async () => {
    const { script, hands, tap, hide } = setup();
    expect((await script.play([{ do: "remove" }], 5000, hands)).moves[0]).toMatchObject({ ok: false, problem: "Only add works." });
    hide();
    expect((await script.play([{ do: "add" }], 5000, hands)).moves[0]?.problem).toContain("doesn't know this screen");
    const pay = setup(`function read() { return { screen: "pay", stop: true, actions: ["buy"] }; }\nfunction act() { return { steps: [{ tap: [0.5, 0.5] }] }; }`);
    const played = await pay.script.play([{ do: "buy" }], 5000, pay.hands);
    expect(played.moves[0]?.problem).toContain("Only the user");
    expect(played.state.actions).toEqual([]);
    expect([tap, pay.tap].map((hand) => hand.mock.calls.length)).toEqual([0, 0]);
  });

  it("does nothing once the agent is paused", async () => {
    const { script, hands, tap } = setup();
    vi.mocked(hands.check).mockImplementation(() => {
      throw new Error("Agents are paused.");
    });
    await expect(script.play([{ do: "add" }], 5000, hands)).rejects.toThrow("paused");
    expect(tap).not.toHaveBeenCalled();
  });

  it.each([
    ["returns nothing useful", `function read() { return { screen: "x", values: { a: {} } }; }`],
    ["adds something unknown", `function read() { return { screen: "x", html: "<b>" }; }`],
    ["fails", `function read() { throw new Error("broken"); }`],
    ["remembers too much", `function read() { return { screen: "x", memory: "x".repeat(30000) }; }`],
  ])("says so when the code %s", async (_name, code) => {
    const { script, cards } = setup(code);
    await expect(script.read(() => undefined)).rejects.toThrow("The helper Counter failed.");
    expect(cards.at(-1)?.status).toBe("unsure");
  });

  it("refuses taps outside the screen and too many steps", async () => {
    for (const steps of ["[{ tap: [2, 0] }]", "Array.from({ length: 21 }, () => ({ tap: [0, 0] }))", `[{ type: "x" }]`]) {
      const { script, hands, tap } = setup(`function read() { return { screen: "x" }; }\nfunction act() { return { steps: ${steps} }; }`);
      await expect(script.play([{ do: "go" }], 5000, hands)).rejects.toThrow("act returned something");
      expect(tap).not.toHaveBeenCalled();
    }
  });
});

describe("the helper store", () => {
  it("only lets the version run that the user saw", () => {
    const { files } = memoryFiles();
    const store = new HelperStore(files);
    const first = store.propose(source, "claude", "2026-12-25").helper;
    expect(store.allowed(APP)).toBeUndefined();
    const second = store.propose({ ...source, about: "Reads the counter. Changed." }, "claude", "2026-12-25").helper;
    expect(() => store.allow({ package: APP, hash: first.hash })).toThrow("changed meanwhile");
    store.allow({ package: APP, hash: second.hash });
    expect(store.allowed(APP)?.hash).toBe(second.hash);
    store.propose(source, "other", "2026-12-26");
    expect([store.allowed(APP)?.hash, store.waiting()]).toEqual([second.hash, 1]);
    store.remove({ package: APP, hash: first.hash });
    expect(store.waiting()).toBe(0);
    expect(store.propose({ ...source, about: "Reads the counter. Changed." }, "claude", "2026-12-27").allowed).toBe(true);
    store.remove({ package: APP, hash: second.hash });
    expect(store.list()).toEqual([]);
  });

  it("doesn't run a file that was edited after the user allowed it", () => {
    const { files, kept } = memoryFiles();
    const store = new HelperStore(files);
    store.allow({ package: APP, hash: store.propose(source, "claude", "2026-12-25").helper.hash });
    const name = `${APP}.json`;
    kept.set(name, (kept.get(name) ?? "").replace("Only add works.", "Something else."));
    expect(store.allowed(APP)).toBeUndefined();
  });

  it("refuses code with mistakes, hidden characters or without read", () => {
    const store = new HelperStore(memoryFiles().files);
    const propose = (code: string) => () => store.propose({ ...source, code }, "claude", "2026-12-25");
    expect(propose("function read() {\n  return {;\n}")).toThrow("line 2");
    expect(propose("function read() { return null; } // \u202e")).toThrow("invisible characters");
    expect(propose("const x = 1;")).toThrow("function read(input)");
    expect(() => store.propose({ ...source, package: "../x" }, "claude", "2026-12-25")).toThrow("package");
  });
});

describe("the helper manager", () => {
  it("offers written helpers after the user allowed them, and never replaces a built-in one", () => {
    const store = new HelperStore(memoryFiles().files);
    const manager = new HelperManager(undefined, () => undefined, { store, room: room() });
    const { hash } = store.propose(source, "claude", "2026-12-25").helper;
    expect(manager.has(APP)).toBe(false);
    expect(manager.summaries().at(-1)?.notes).toContain("the user has to allow it");
    store.allow({ package: APP, hash });
    expect(manager.has(APP)).toBe(true);
    expect(manager.builtIn("org.lichess.mobileV2")).toBe(true);
  });
});
