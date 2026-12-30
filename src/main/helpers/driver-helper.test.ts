import { Script, createContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import type { Action, Element, Observation } from "../drivers/contract.js";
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
type AddressedObservation = Observation & { readonly address?: string };
type AddressedElement = Element & { readonly address?: string };

function seen(scope: string | undefined, elements: readonly Element[] = [ELEMENT({})], extra: { address?: string; stateId?: string } = {}): AddressedObservation {
  return {
    stateId: extra.stateId ?? "s1",
    ...(scope === undefined ? {} : { scope }),
    ...(extra.address === undefined ? {} : { address: extra.address }),
    elements,
    text: "page",
  };
}

function setup(code: string, options: { scope?: string; autoAllow?: boolean; allowed?: boolean } = {}) {
  const scope = options.scope ?? "web:example.com";
  const { files } = memoryFiles();
  const store = new HelperStore(files);
  const saved = store.propose({ scope, name: "Test", about: "Reads a test page and acts on it.", code }, "claude", "2026-12-30");
  if (options.autoAllow !== false) store.allow({ scope, hash: saved.helper.hash });
  const place = room();
  let observation: AddressedObservation = seen(scope);
  const actions: { readonly stateId: string; readonly actions: readonly Action[] }[] = [];
  const sleeps: number[] = [];
  const cards: unknown[] = [];
  const checks = vi.fn<() => void>();
  let onAct: ((next: { action: Action; index: number }) => AddressedObservation | undefined) | undefined;
  const host: DriverHelperHost = {
    kind: "browser",
    now: () => 0,
    sleep: async (ms) => void sleeps.push(ms),
    observe: async () => observation,
    act: async (stateId, batch): Promise<HostActResult> => {
      checks();
      const results = batch.map((action, index) => {
        actions.push({ stateId, actions: [action] });
        const next = onAct?.({ action, index });
        if (next !== undefined) observation = next;
        return { outcome: "done" as const };
      });
      return {
        steps: results,
        notRun: 0,
        ...(onAct === undefined ? {} : { observation }),
      };
    },
    check: checks,
    size: () => ({ width: 1000, height: 2000 }),
    show: (card) => void cards.push(card),
  };
  return {
    store,
    place,
    host,
    actions,
    sleeps,
    cards,
    checks,
    setObservation: (next: AddressedObservation) => {
      observation = next;
    },
    onAct: (listener: ((next: { action: Action; index: number }) => AddressedObservation | undefined) | undefined) => {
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
      refs: input.elements.map((element) => element.ref).join(","),
    },
    actions: ["save"],
  };
}`;

describe("a helper on a driver session", () => {
  it("gives elements, link addresses and the page address without private values or secret field values", async () => {
    const { place, setObservation, helper } = setup(READ_CODE);
    const link: AddressedElement = { ...ELEMENT({ ref: 1, role: "link", name: "Item" }), address: "/item?token=link-secret&id=4" };
    const password = ELEMENT({ ref: 2, role: "textbox", name: "Password", value: "hunter2", secret: true });
    const voucher = ELEMENT({ ref: 3, role: "textbox", name: "Voucher", value: "WINTER" });
    setObservation(seen("web:example.com", [link, password, voucher], { address: "https://example.com/search?q=page-secret&page=2#top" }));
    const state = await helper().read();
    expect(state.values).toEqual({
      address: "https://example.com/search?q=…&page=…",
      link: "https://example.com/item?token=…&id=…",
      passwordHasValue: false,
      voucher: "WINTER",
      refs: "1,2,3",
    });
    const input = place.inputs.join("\n");
    expect(input).not.toContain("hunter2");
    expect(input).not.toContain("link-secret");
    expect(input).not.toContain("page-secret");
    expect(input).toContain("WINTER");
  });

  it("runs steps by element and position through the host, one action for every step", async () => {
    const code = `function read() { return { screen: "form", actions: ["save"] }; }
function act() {
  return { steps: [
    { fill: 1, text: "Ada" },
    { select: 2, option: "DE" },
    { click: 3 },
    { press: "Enter" },
    { wait: 25 },
    { tap: [0.5, 0.25] },
    { swipe: [[0.1, 0.2], [0.3, 0.4]], ms: 100 },
  ] };
}`;
    const { helper, actions, sleeps, cards } = setup(code);
    const played = await helper().play([{ do: "save" }], 5000);
    expect(played.moves.map(({ ok }) => ok)).toEqual([true]);
    expect(actions.map(({ stateId }) => stateId)).toEqual(["s1", "s1", "s1", "s1", "s1", "s1"]);
    expect(actions.map(({ actions: batch }) => batch[0])).toEqual([
      { do: "fill", element: 1, text: "Ada" },
      { do: "select", element: 2, option: "DE" },
      { do: "click", element: 3 },
      { do: "press", key: "Enter" },
      { do: "click_at", at: { x: 500, y: 500 } },
      { do: "drag_at", from: { x: 100, y: 400 }, to: { x: 300, y: 800 } },
    ]);
    expect(sleeps).toContain(25);
    expect(JSON.stringify(cards)).toContain("Doing save");
  });

  it("opens only addresses inside its own scope", async () => {
    const address = "https://shop.example.com/items";
    const good = setup(`function read() { return { screen: "x" }; }\nfunction act() { return { steps: [{ goto: ${JSON.stringify(address)} }] }; }`);
    await good.helper().play([{ do: "open" }], 5000);
    expect(good.actions.map(({ actions }) => actions[0])).toEqual([{ do: "goto", address }]);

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
      expect(bad.actions).toEqual([]);
    }
  });

  it("does not run at all when it isn't allowed, and stops when its allowed version changes", async () => {
    const waiting = setup(READ_CODE, { autoAllow: false });
    expect(() => waiting.helper()).toThrow("isn't allowed");
    expect(waiting.place.inputs).toEqual([]);
    // The waiting version was never allowed: a made-up hash doesn't allow it either.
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
  });

  it("never reads another website and stops at once when a step leaves the scope", async () => {
    const outside = setup(READ_CODE);
    outside.setObservation(seen("web:evil.com"));
    await expect(outside.helper().read()).rejects.toThrow("page left example.com");
    expect(outside.place.inputs).toEqual([]);

    const code = `function read() { return { screen: "x" }; }
function act() { return { steps: [{ click: 1 }, { click: 2 }] }; }`;
    const leaving = setup(code);
    leaving.setObservation(seen("web:example.com", [ELEMENT({ ref: 1, role: "link", name: "Away" }), ELEMENT({ ref: 2, name: "Never" })]));
    leaving.onAct(({ index }) => (index === 0 ? seen("web:evil.com", [ELEMENT({ ref: 1, name: "There" })], { stateId: "s2" }) : undefined));
    await expect(leaving.helper().play([{ do: "leave" }], 5000)).rejects.toThrow("page left example.com");
    expect(leaving.actions).toHaveLength(1);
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
    expect(paused.actions).toEqual([]);

    const during = setup(code);
    const helper = during.helper();
    during.host.act = async (stateId, actions) => {
      during.actions.push({ stateId, actions: [actions[0] as Action] });
      return { steps: [{ outcome: "held", message: "The user paused agents in Ghosthands. Wait until they resume." }], notRun: 1, stopped: { reason: "paused", message: "paused" } };
    };
    await expect(helper.play([{ do: "go" }], 5000)).rejects.toThrow("paused");
    expect(during.actions).toHaveLength(1);
  });

  it("waits for a condition and gives up after the timeout even when the clock does not move", async () => {
    const setupWait = setup(`function read() { return { screen: "x", values: { count: 1 } }; }`);
    const state = await setupWait.helper().wait("count == 1", 500);
    expect(state.met).toBe(true);
    const waited = await setupWait.helper().wait("count == 99", 100);
    expect(waited.met).toBe(false);
    expect(waited.waitedMs).toBeGreaterThanOrEqual(100);
  });

  it("returns rows with where and when they were read, and refuses too many rows", async () => {
    const rows = setup(`function read() { return { screen: "offers", rows: [{ name: "Earbuds", price: 29.9, available: true }] }; }`);
    const state = await rows.helper().read();
    expect(state.rows).toEqual([{ name: "Earbuds", price: 29.9, available: true }]);
    expect(state.rowsFrom).toEqual({ scope: "web:example.com", at: "1970-01-01T00:00:00.000Z" });
    expect(state.scope).toBe("web:example.com");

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
