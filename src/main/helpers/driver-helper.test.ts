import { Script, createContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import type { Action, ActionKind, Element, Observation } from "../drivers/contract.js";
import type { HostActResult } from "../drivers/host.js";
import type { GameProfileFiles } from "../games/store.js";
import { DriverHelper, type DriverHelperHost } from "./driver-helper.js";
import { HelperStore } from "./helper-store.js";
import type { HelperRoom } from "./locked-room.js";
import { HelperManager } from "./manager.js";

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

const ELEMENT = (part: Partial<Element>): Element => ({ ref: 1, role: "button", name: "Go", ...part });

function seen(scope: string | undefined, elements: readonly Element[] = [ELEMENT({})], extra: { address?: string; stateId?: string } = {}): Observation {
  return {
    stateId: extra.stateId ?? "s1",
    ...(scope === undefined ? {} : { scope }),
    ...(extra.address === undefined ? {} : { address: extra.address }),
    elements,
    text: "page",
  };
}

const ALL_ACTIONS: readonly ActionKind[] = ["click", "fill", "select", "press", "goto", "click_at", "drag_at"];

function setup(
  code: string,
  options: {
    scope?: string;
    autoAllow?: boolean;
    actions?: readonly ActionKind[];
    size?: { readonly width: number; readonly height: number } | undefined;
  } = {},
) {
  const scope = options.scope ?? "web:example.com";
  const { files } = memoryFiles();
  const store = new HelperStore(files);
  const saved = store.propose({ scope, name: "Test", about: "Reads a test page and acts on it.", code }, "claude", "2026-12-30");
  if (options.autoAllow !== false) store.allow({ scope, hash: saved.helper.hash });
  const place = room();
  let observation: Observation = seen(scope);
  const calls: { readonly stateId: string; readonly actions: readonly Action[] }[] = [];
  const sleeps: number[] = [];
  const cards: unknown[] = [];
  const checks = vi.fn<() => void>();
  let onAct:
    | ((batch: readonly Action[], stateId: string) => {
        readonly observation?: Observation;
        readonly stopAfter?: number;
        readonly stopped?: { readonly reason: "driver"; readonly message: string };
      } | undefined)
    | undefined;
  const host: DriverHelperHost = {
    kind: "browser",
    capabilities: { actions: options.actions ?? ALL_ACTIONS },
    now: () => 0,
    sleep: async (ms) => void sleeps.push(ms),
    observe: async () => observation,
    act: async (stateId, batch): Promise<HostActResult> => {
      checks();
      calls.push({ stateId, actions: batch });
      const change = onAct?.(batch, stateId);
      if (change?.observation !== undefined) observation = change.observation;
      if (change?.stopped !== undefined) {
        const done = change.stopAfter ?? 0;
        return {
          steps: batch.slice(0, done).map(() => ({ outcome: "done" as const })),
          notRun: batch.length - done,
          stopped: { reason: change.stopped.reason, message: change.stopped.message },
          observation,
        };
      }
      return {
        steps: batch.map(() => ({ outcome: "done" as const })),
        notRun: 0,
        ...(change?.observation === undefined ? {} : { observation: change.observation }),
      };
    },
    check: checks,
    size: () => options.size === undefined && "size" in options ? undefined : (options.size ?? { width: 1000, height: 2000 }),
    show: (card) => void cards.push(card),
  };
  return {
    store,
    place,
    host,
    calls,
    sleeps,
    cards,
    checks,
    setObservation: (next: Observation) => {
      observation = next;
    },
    onAct: (listener: typeof onAct) => {
      onAct = listener;
    },
    helper: () => new DriverHelper(store, scope, place, host),
  };
}

const READ_CODE = `function read(input) {
  const byRef = Object.fromEntries(input.elements.map((element) => [element.ref, element]));
  return {
    screen: "form",
    values: {
      address: input.address,
      link: byRef[1].address,
      passwordHasValue: "value" in byRef[2],
      voucher: byRef[3].value,
      refs: input.elements.map((element) => element.ref).join(",").slice(0, 200),
      cut: input.cut === true,
      count: input.elements.length,
    },
    actions: ["save"],
  };
}`;

describe("a helper on a driver session", () => {
  it("gives elements, full link addresses, the shortened page address and no secret field values", async () => {
    const { place, setObservation, helper } = setup(READ_CODE);
    const link: Element = { ...ELEMENT({ ref: 1, role: "link", name: "Item" }), address: "/item?token=link-secret&id=4" };
    const password = ELEMENT({ ref: 2, role: "textbox", name: "Password", value: "hunter2", secret: true });
    const voucher = ELEMENT({ ref: 3, role: "textbox", name: "Voucher", value: "WINTER" });
    setObservation(seen("web:example.com", [link, password, voucher], { address: "https://example.com/search?q=page-secret&page=2#top" }));
    const state = await helper().read();
    expect(state.values).toEqual({
      address: "https://example.com/search?q=…&page=…",
      link: "https://example.com/item?token=link-secret&id=4",
      passwordHasValue: false,
      voucher: "WINTER",
      refs: "1,2,3",
      cut: false,
      count: 3,
    });
    const input = place.inputs.join("\n");
    expect(input).not.toContain("hunter2");
    expect(input).not.toContain("page-secret");
    expect(input).toContain("link-secret");
    expect(input).toContain("WINTER");
  });

  it("reads 5,000 elements and marks the input as cut when there are more", async () => {
    const many = setup(READ_CODE);
    many.setObservation(seen("web:example.com", Array.from({ length: 5_001 }, (_, index) => ELEMENT({ ref: index + 1, name: `Item ${index}` }))));
    const cut = await many.helper().read();
    expect(cut.values).toMatchObject({ cut: true, count: 5_000 });
    const parsed = JSON.parse(many.place.inputs[0] ?? "{}") as { elements: unknown[]; cut?: boolean; size?: unknown };
    expect(parsed.elements).toHaveLength(5_000);
    expect(parsed.cut).toBe(true);

    const exact = setup(READ_CODE);
    exact.setObservation(seen("web:example.com", Array.from({ length: 5_000 }, (_, index) => ELEMENT({ ref: index + 1, name: `Item ${index}` }))));
    const full = await exact.helper().read();
    expect(full.values).toMatchObject({ cut: false, count: 5_000 });
  });

  it("batches all element steps up to the next wait and sends positions in their own batch", async () => {
    const code = `function read() { return { screen: "form", actions: ["save"] }; }
function act() {
  return { steps: [
    { fill: 1, text: "Ada" },
    { select: 2, option: "DE" },
    { click: 3 },
    { press: "Enter" },
    { wait: 25 },
    { tap: [0.5, 0.25] },
  ] };
}`;
    const { helper, calls, sleeps, cards } = setup(code);
    const played = await helper().play([{ do: "save" }], 5000);
    expect(played.moves.map(({ ok }) => ok)).toEqual([true]);
    expect(calls.map(({ stateId }) => stateId)).toEqual(["s1", "s1"]);
    expect(calls[0]?.actions).toEqual([
      { do: "fill", element: 1, text: "Ada" },
      { do: "select", element: 2, option: "DE" },
      { do: "click", element: 3 },
      { do: "press", key: "Enter" },
    ]);
    expect(calls[1]?.actions).toEqual([{ do: "click_at", at: { x: 500, y: 500 } }]);
    expect(sleeps).toContain(25);
    expect(JSON.stringify(cards)).toContain("Doing save");
  });

  it("refuses hold, swipe, unknown capabilities and unknown sizes instead of doing something else", async () => {
    for (const [step, message] of [
      ["{ hold: [0.5, 0.5], ms: 700 }", "can't hold a point for a set time"],
      ["{ swipe: [[0.1, 0.2], [0.3, 0.4]], ms: 100 }", "can't swipe for a set time"],
      ["{ swipe: [[0.1, 0.2], [0.3, 0.4]], ms: 100 }", "Nothing was done"],
    ] as const) {
      const refused = setup(`function read() { return { screen: "x" }; }\nfunction act() { return { steps: [${step}] }; }`);
      await expect(refused.helper().play([{ do: "go" }], 5000)).rejects.toThrow(message);
      expect(refused.calls).toEqual([]);
    }

    const noClick = setup(`function read() { return { screen: "x" }; }\nfunction act() { return { steps: [{ click: 1 }] }; }`, { actions: ["fill"] });
    await expect(noClick.helper().play([{ do: "go" }], 5000)).rejects.toThrow("can't do that");
    expect(noClick.calls).toEqual([]);

    const noPosition = setup(`function read() { return { screen: "x" }; }\nfunction act() { return { steps: [{ tap: [0.5, 0.5] }] }; }`, { actions: ["click"] });
    await expect(noPosition.helper().play([{ do: "go" }], 5000)).rejects.toThrow("can't tap by position");
    expect(noPosition.calls).toEqual([]);

    const noSize = setup(`function read() { return { screen: "x" }; }\nfunction act() { return { steps: [{ tap: [0.5, 0.5] }] }; }`, { size: undefined });
    await expect(noSize.helper().play([{ do: "go" }], 5000)).rejects.toThrow("screen size isn't known");
    expect(noSize.calls).toEqual([]);
  });

  it("refuses later steps as stale when a batch changed the page", async () => {
    const code = `function read() { return { screen: "x" }; }
function act() { return { steps: [{ click: 1 }, { click: 2 }] }; }`;
    const stale = setup(code);
    stale.setObservation(seen("web:example.com", [ELEMENT({ ref: 1, role: "link", name: "Next" }), ELEMENT({ ref: 2, name: "Later" })], { address: "https://example.com/a" }));
    stale.onAct(() => ({
      observation: seen("web:example.com", [ELEMENT({ ref: 1, name: "New page" })], { address: "https://example.com/b", stateId: "s2" }),
      stopAfter: 1,
      stopped: { reason: "driver", message: "The page changed, so the rest was not done." },
    }));
    await expect(stale.helper().play([{ do: "go" }], 5000)).rejects.toThrow(/stale.*one action per page/);
    expect(stale.calls).toHaveLength(1);
    expect(stale.calls[0]?.actions).toHaveLength(2);

    // A goto always changes the page, so a later step in the same plan is stale too.
    const afterGoto = setup(`function read() { return { screen: "x" }; }
function act() { return { steps: [{ goto: "https://example.com/next" }, { click: 1 }] }; }`);
    await expect(afterGoto.helper().play([{ do: "open" }], 5000)).rejects.toThrow(/stale/);
    expect(afterGoto.calls).toHaveLength(1);
  });

  it("opens only addresses inside its own scope", async () => {
    const address = "https://shop.example.com/items";
    const good = setup(`function read() { return { screen: "x" }; }\nfunction act() { return { steps: [{ goto: ${JSON.stringify(address)} }] }; }`);
    await good.helper().play([{ do: "open" }], 5000);
    expect(good.calls.map(({ actions }) => actions[0])).toEqual([{ do: "goto", address }]);

    for (const outside of [
      "https://evil.com/",
      "https://example.com.evil.com/",
      "https://evil-example.com/",
      "https://co.uk/",
      "javascript:alert(1)",
      "file:///C:/Windows/win.ini",
      "https://user:pass@example.com/",
      "https://example.com@evil.com/",
    ]) {
      const bad = setup(`function read() { return { screen: "x" }; }\nfunction act() { return { steps: [{ goto: ${JSON.stringify(outside)} }] }; }`);
      await expect(bad.helper().play([{ do: "open" }], 5000)).rejects.toThrow(/may only open|isn't an http|password/);
      expect(bad.calls).toEqual([]);
    }
  });

  it("does not run at all when it isn't allowed, and stops when its allowed version changes", async () => {
    const waiting = setup(READ_CODE, { autoAllow: false });
    expect(() => waiting.helper()).toThrow("isn't allowed");
    expect(waiting.place.inputs).toEqual([]);
    expect(() => waiting.store.allow({ scope: "web:example.com", hash: "0".repeat(64) })).toThrow("changed meanwhile");
    expect(waiting.store.allowed("web:example.com")).toBeUndefined();

    const simple = `function read() { return { screen: "x" }; }`;
    const allowed = setup(simple);
    const helper = allowed.helper();
    await helper.read();
    const before = allowed.place.inputs.length;
    const newer = allowed.store.propose({ scope: "web:example.com", name: "Test", about: "Reads a test page and acts on it, changed.", code: simple }, "claude", "2026-12-31");
    allowed.store.allow({ scope: "web:example.com", hash: newer.helper.hash });
    await expect(helper.read()).rejects.toThrow("isn't allowed any more");
    expect(allowed.place.inputs.length).toBe(before);

    // The version is checked before and after a batch too.
    const revoked = setup(`function read() { return { screen: "x" }; }
function act() { return { steps: [{ click: 1 }, { click: 1 }] }; }`);
    const running = revoked.helper();
    const hash = revoked.store.allowed("web:example.com")?.hash ?? "";
    revoked.onAct(() => {
      revoked.store.remove({ scope: "web:example.com", hash });
      return undefined;
    });
    await expect(running.play([{ do: "go" }], 5000)).rejects.toThrow("isn't allowed any more");
    expect(revoked.calls).toHaveLength(1);
  });

  it("never reads another website and stops at once when a step leaves the scope", async () => {
    const outside = setup(READ_CODE);
    outside.setObservation(seen("web:evil.com"));
    await expect(outside.helper().read()).rejects.toThrow("page left example.com");
    expect(outside.place.inputs).toEqual([]);

    const code = `function read() { return { screen: "x" }; }
function act() { return { steps: [{ click: 1 }, { click: 2 }] }; }`;
    const leaving = setup(code);
    leaving.setObservation(seen("web:example.com", [ELEMENT({ ref: 1, role: "link", name: "Away" }), ELEMENT({ ref: 2, name: "Never" })], { address: "https://example.com/a" }));
    leaving.onAct(() => ({
      observation: seen("web:evil.com", [ELEMENT({ ref: 1, name: "There" })], { stateId: "s2", address: "https://evil.com/" }),
      stopAfter: 1,
      stopped: { reason: "driver", message: "The page moved to another site." },
    }));
    await expect(leaving.helper().play([{ do: "leave" }], 5000)).rejects.toThrow("page left example.com");
    expect(leaving.calls).toHaveLength(1);
    expect(leaving.place.inputs.join()).not.toContain("There");
  });

  it("stops at once when agents are paused", async () => {
    const code = `function read() { return { screen: "x" }; }
function act() { return { steps: [{ click: 1 }, { click: 1 }] }; }`;
    const paused = setup(code);
    paused.checks.mockImplementation(() => {
      throw new Error("The user paused agents in Ghosthands. Wait until they resume.");
    });
    await expect(paused.helper().play([{ do: "go" }], 5000)).rejects.toThrow("paused");
    expect(paused.calls).toEqual([]);

    const during = setup(code);
    const helper = during.helper();
    during.host.act = async (stateId, actions) => {
      during.calls.push({ stateId, actions });
      return { steps: [{ outcome: "held", message: "The user paused agents in Ghosthands. Wait until they resume." }], notRun: 1, stopped: { reason: "paused", message: "paused" } };
    };
    await expect(helper.play([{ do: "go" }], 5000)).rejects.toThrow("paused");
    expect(during.calls).toHaveLength(1);
  });

  it("waits for a condition and gives up after the timeout even when the clock does not move", async () => {
    const setupWait = setup(`function read() { return { screen: "x", values: { count: 1 } }; }`);
    const state = await setupWait.helper().wait("count == 1", 500);
    expect(state.met).toBe(true);
    const waited = await setupWait.helper().wait("count == 99", 100);
    expect(waited.met).toBe(false);
    expect(waited.waitedMs).toBeGreaterThanOrEqual(100);
  });

  it("returns rows and the card with where and when they were read, and refuses too many rows", async () => {
    const rows = setup(`function read() { return {
      screen: "offers",
      rows: [{ name: "Earbuds", price: 29.9, available: true }],
      card: { message: "Two offers", facts: [{ name: "Best", value: "Earbuds" }] },
    }; }`);
    const state = await rows.helper().read();
    expect(state.rows).toEqual([{ name: "Earbuds", price: 29.9, available: true }]);
    expect(state.rowsFrom).toEqual({ scope: "web:example.com", at: "1970-01-01T00:00:00.000Z" });
    expect(state.scope).toBe("web:example.com");
    expect(state.card).toMatchObject({ message: "Two offers" });

    const tooMany = setup(`function read() { return { screen: "offers", rows: Array.from({ length: 201 }, () => ({ name: "x" })) }; }`);
    await expect(tooMany.helper().read()).rejects.toThrow("read returned something Ghosthands can't use");
  });

  it("shows a card and keeps running copies under the helper manager", async () => {
    const { files } = memoryFiles();
    const store = new HelperStore(files);
    const simpleCode = `function read() { return { screen: "form", values: { n: 1 } }; }`;
    const saved = store.propose({ scope: "web:example.com", name: "Reader", about: "Reads the test page and reports what it saw.", code: simpleCode }, "claude", "2026-12-30");
    const cards: unknown[] = [];
    const manager = new HelperManager(undefined, (next) => void cards.push(next), { store, room: room() });
    const simple = setup(simpleCode);
    expect(() =>
      manager.openDriver("web:example.com", { agentId: "anna", agentName: "anna", slot: 1, serial: "browser-1", deviceName: "browser-1" }, simple.host),
    ).toThrow("no allowed helper");
    store.allow({ scope: "web:example.com", hash: saved.helper.hash });
    const driver = manager.openDriver("web:example.com", { agentId: "anna", agentName: "anna", slot: 1, serial: "browser-1", deviceName: "browser-1" }, simple.host);
    await driver.read();
    expect(JSON.stringify(cards.at(-1))).toContain("form");
    expect(manager.cards()[0]).toMatchObject({ title: "Reader", app: "example.com" });
  });
});
