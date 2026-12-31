import { describe, expect, it } from "vitest";
import {
  macroSchema,
  type Macro,
  type MacroDeviceChoice,
  type MacroDeviceSlot,
  type MacroStep,
} from "../../shared/macros.js";
import type { AgentSession } from "../agents/identity.js";
import type { MacroActor, MacroDevice, MacroElement, MacroLook } from "./device.js";
import { MacroRuns, type OpenMacroDevice } from "./runs.js";
import { MacroStore, type MacroFiles } from "./store.js";

class MemoryFiles implements MacroFiles {
  readonly entries = new Map<string, string>();
  list(): readonly string[] {
    return [...this.entries.keys()];
  }
  read(name: string): string | undefined {
    return this.entries.get(name);
  }
  write(name: string, content: string): void {
    this.entries.set(name, content);
  }
  remove(name: string): void {
    this.entries.delete(name);
  }
}

function macro(
  id: string,
  name: string,
  steps: MacroStep[],
  options: { createdBy?: string; changedBy?: string[]; devices?: readonly MacroDeviceSlot[] } = {},
): Macro {
  return macroSchema.parse({
    id,
    name,
    createdBy: options.createdBy ?? "user",
    ...(options.changedBy === undefined ? {} : { changedBy: options.changedBy }),
    ...(options.devices === undefined ? {} : { devices: options.devices }),
    steps,
  });
}

function storeWith(...macros: Macro[]): MacroStore {
  const store = new MacroStore(new MemoryFiles());
  for (const item of macros) store.save(item);
  return store;
}

function deferred(): { readonly promise: Promise<void>; readonly resolve: () => void } {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

interface FakeDevice extends MacroDevice {
  readonly calls: string[];
  setLookElements(elements: readonly MacroElement[]): void;
  setOnFill(fn: ((signal: AbortSignal) => Promise<void>) | undefined): void;
  setOnTap(fn: (() => Promise<void>) | undefined): void;
}

function fakeDevice(kind: "phone" | "browser" | "desktop" = "phone", name = "Phone"): FakeDevice {
  const calls: string[] = [];
  let elements: readonly MacroElement[] = [];
  let onFill: ((signal: AbortSignal) => Promise<void>) | undefined;
  let onTap: (() => Promise<void>) | undefined;
  const device: FakeDevice = {
    kind,
    name,
    calls,
    setLookElements: (next) => {
      elements = next;
    },
    setOnFill: (fn) => {
      onFill = fn;
    },
    setOnTap: (fn) => {
      onTap = fn;
    },
    async look(): Promise<MacroLook> {
      calls.push("look");
      return { state: "1", elements, text: "" };
    },
    async click(_look, element): Promise<void> {
      calls.push(`click:${element.name}`);
      if (onTap !== undefined) await onTap();
    },
    async fill(_look, _element, value, signal): Promise<void> {
      calls.push(`fill:${value}`);
      if (onFill !== undefined) await onFill(signal);
    },
    async select(_look, _element, option): Promise<void> {
      calls.push(`select:${option}`);
    },
    async press(key): Promise<void> {
      calls.push(`press:${key}`);
    },
    async scroll(direction, amount): Promise<void> {
      calls.push(`scroll:${direction}:${amount}`);
    },
    async open(what): Promise<void> {
      calls.push(`open:${what}`);
    },
    async special(step): Promise<void> {
      calls.push(`special:${step.kind}`);
    },
    check(): void {
      calls.push("check");
    },
    async close(): Promise<void> {
      calls.push("close");
    },
    touch: {
      async tap(): Promise<void> {
        calls.push("tap");
        if (onTap !== undefined) await onTap();
      },
      async swipe(): Promise<void> {
        calls.push("swipe");
      },
      async type(text): Promise<void> {
        calls.push(`type:${text}`);
      },
      async key(key): Promise<void> {
        calls.push(`key:${key}`);
      },
      async game(packageName): Promise<void> {
        calls.push(`game:${packageName}`);
      },
      size: () => ({ width: 1080, height: 2400 }),
    },
  };
  return device;
}

function phoneChoice(device = "SERIAL1", slot = "phone"): MacroDeviceChoice {
  return { slot, device };
}

function setup(options: {
  macros: Macro[];
  device?: FakeDevice;
  isPaused?: () => boolean;
  openDevice?: OpenMacroDevice;
  newId?: () => string;
}) {
  const progress: Array<{
    readonly runId: string;
    readonly step: number;
    readonly state: string;
    readonly error?: string | undefined;
  }> = [];
  const opened: Array<{
    readonly choice: MacroDeviceChoice;
    readonly slot: MacroDeviceSlot;
    readonly actor: MacroActor;
    readonly signal?: AbortSignal | undefined;
    readonly agent?: AgentSession | undefined;
  }> = [];
  const store = storeWith(...options.macros);
  const openDevice: OpenMacroDevice = options.openDevice ?? (async (choice, slot, actor, signal, agent) => {
    opened.push({ choice, slot, actor, signal, agent });
    return options.device ?? fakeDevice();
  });
  const runs = new MacroRuns({
    macros: store,
    openDevice,
    send: (item) => progress.push(item),
    ...(options.isPaused === undefined ? {} : { isPaused: options.isPaused }),
    ...(options.newId === undefined ? {} : { newId: options.newId }),
    sleep: async () => undefined,
  });
  return { runs, progress, opened, store };
}

const oneTap: MacroStep[] = [{ kind: "tap", position: { x: 0.5, y: 0.5 } }];

describe("MacroRuns", () => {
  it("starts a run, reports progress for every step and answers with the run id", async () => {
    const device = fakeDevice();
    const task = macro("m1", "Order coffee", [
      { kind: "tap", position: { x: 0.5, y: 0.5 } },
      { kind: "tap", position: { x: 0.2, y: 0.3 } },
    ]);
    const { runs, progress, opened } = setup({ macros: [task], device });
    const started = await runs.start({ macroId: "m1", devices: [phoneChoice()] }, { kind: "user", name: "user", riskAllowed: false });
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    const finished = await runs.wait(started.runId);
    expect(finished).toMatchObject({
      runId: started.runId,
      macroId: "m1",
      macroName: "Order coffee",
      startedBy: "user",
      devices: [{ slot: "phone", device: "SERIAL1" }],
      step: 2,
      totalSteps: 2,
      state: "done",
    });
    expect(device.calls.filter((call) => call === "tap")).toHaveLength(2);
    expect(opened).toHaveLength(1);
    expect(opened[0]?.slot).toEqual({ id: "phone", kind: "phone" });
    expect(opened[0]?.actor).toEqual({ kind: "user", name: "user", riskAllowed: true });
    expect(progress.some((item) => item.step === 1 && item.state === "running")).toBe(true);
    expect(progress.some((item) => item.step === 2 && item.state === "running")).toBe(true);
    expect(progress.at(-1)).toMatchObject({ step: 2, state: "done" });
  });

  it("keeps risky steps asking for a user macro that an agent changed or made", async () => {
    const agentMade = macro("m1", "Agent macro", oneTap, { createdBy: "claude-code" });
    const userWithAgentEdit = macro("m2", "Edited", oneTap, { createdBy: "user", changedBy: ["claude-code"] });
    const nestedOwn = macro("m3", "Nested own", [{ kind: "macro", macro: "Agent macro" }]);
    const device = fakeDevice();
    const { runs, opened } = setup({ macros: [agentMade, userWithAgentEdit, nestedOwn], device });
    for (const id of ["m1", "m2", "m3"]) {
      const started = await runs.start({ macroId: id, devices: [phoneChoice()] }, { kind: "user", name: "user", riskAllowed: true });
      expect(started.ok).toBe(true);
      if (started.ok) await runs.wait(started.runId);
    }
    expect(opened.map((item) => item.actor.riskAllowed)).toEqual([false, false, false]);
  });

  it("never allows risk for an agent, passes the real session to openDevice, and fails without one", async () => {
    const task = macro("m1", "Order coffee", oneTap);
    const device = fakeDevice();
    const session: AgentSession = { id: "agent-1", nickname: "claude-code", slot: 2 };
    const { runs, opened, progress } = setup({ macros: [task], device });
    const without = await runs.start(
      { macroId: "m1", devices: [phoneChoice()] },
      { kind: "agent", name: "claude-code", riskAllowed: true },
    );
    expect(without.ok).toBe(false);
    expect(opened).toHaveLength(0);
    const started = await runs.start(
      { macroId: "m1", devices: [phoneChoice()] },
      { kind: "agent", name: "claude-code", riskAllowed: true },
      session,
    );
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    const finished = await runs.wait(started.runId);
    expect(finished.startedBy).toBe("claude-code");
    expect(opened[0]?.actor.riskAllowed).toBe(false);
    expect(opened[0]?.agent).toBe(session);
    expect(opened[0]?.signal).toBeInstanceOf(AbortSignal);
    expect(progress.length).toBeGreaterThan(0);
  });

  it("refuses a second run on a device and says which macro is running there", async () => {
    const gate = deferred();
    const device = fakeDevice();
    device.setOnTap(() => gate.promise);
    const first = macro("m1", "First macro", oneTap);
    const second = macro("m2", "Second macro", oneTap);
    const { runs } = setup({ macros: [first, second], device });
    const started = await runs.start({ macroId: "m1", devices: [phoneChoice()] }, { kind: "user", name: "user", riskAllowed: false });
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    const blocked = await runs.start({ macroId: "m2", devices: [phoneChoice()] }, { kind: "user", name: "user", riskAllowed: false });
    expect(blocked).toEqual({
      ok: false,
      error: "The macro First macro is already running on SERIAL1. Stop it first, or choose another device.",
    });
    gate.resolve();
    await runs.wait(started.runId);
    const later = await runs.start({ macroId: "m2", devices: [phoneChoice()] }, { kind: "user", name: "user", riskAllowed: false });
    expect(later.ok).toBe(true);
    if (later.ok) await runs.wait(later.runId);
  });

  it("stops a running macro and aborts its step signal", async () => {
    let aborted = false;
    const fillGate = deferred();
    const device = fakeDevice();
    device.setLookElements([{ ref: 1, role: "textbox", name: "Name", text: "Name", at: { x: 0.5, y: 0.5 } }]);
    device.setOnFill((signal) => new Promise<void>((_resolve, reject) => {
      signal.addEventListener("abort", () => {
        aborted = true;
        reject(new Error("Stopped."));
        fillGate.resolve();
      });
    }));
    const task = macro("m1", "Fill name", [{ kind: "fill", target: { role: "textbox", name: "Name" }, text: "Ada" }]);
    const { runs, progress } = setup({ macros: [task], device });
    const started = await runs.start({ macroId: "m1", devices: [phoneChoice()] }, { kind: "user", name: "user", riskAllowed: false });
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    while (!device.calls.some((call) => call.startsWith("fill:"))) {
      await Promise.resolve();
    }
    expect(runs.stop(started.runId)).toBe(true);
    const finished = await runs.wait(started.runId);
    expect(finished).toMatchObject({ state: "stopped", error: "Stopped." });
    expect(aborted).toBe(true);
    expect(progress.at(-1)?.state).toBe("stopped");
    await fillGate.promise;
  });

  it("stops a running macro when agents are paused", async () => {
    let paused = false;
    const device = fakeDevice();
    device.setOnTap(async () => {
      paused = true;
    });
    const task = macro("m1", "Two taps", [
      { kind: "tap", position: { x: 0.5, y: 0.5 } },
      { kind: "tap", position: { x: 0.6, y: 0.5 } },
    ]);
    const { runs } = setup({ macros: [task], device, isPaused: () => paused });
    const started = await runs.start({ macroId: "m1", devices: [phoneChoice()] }, { kind: "user", name: "user", riskAllowed: false });
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    const finished = await runs.wait(started.runId);
    expect(finished.state).toBe("stopped");
    expect(finished.error).toMatch(/paused/);
    expect(device.calls.filter((call) => call === "tap")).toHaveLength(1);
  });

  it("refuses to start while paused", async () => {
    const task = macro("m1", "Order coffee", oneTap);
    const { runs, opened } = setup({ macros: [task], isPaused: () => true });
    const started = await runs.start({ macroId: "m1", devices: [phoneChoice()] }, { kind: "user", name: "user", riskAllowed: false });
    expect(started).toEqual({
      ok: false,
      error: "The user paused all agents in Ghosthands. Wait until they resume.",
    });
    expect(opened).toEqual([]);
  });

  it("keeps the last 20 finished runs in memory, newest first", async () => {
    const task = macro("m1", "Wait", [{ kind: "wait", ms: 1 }]);
    const { runs } = setup({ macros: [task] });
    const ids: string[] = [];
    for (let index = 0; index < 21; index += 1) {
      const started = await runs.start(
        { macroId: "m1", devices: [{ slot: "phone", device: `SERIAL${index}` }] },
        { kind: "user", name: "user", riskAllowed: false },
      );
      expect(started.ok).toBe(true);
      if (!started.ok) return;
      await runs.wait(started.runId);
      ids.push(started.runId);
    }
    const listed = runs.list();
    expect(listed).toHaveLength(20);
    expect(listed[0]?.runId).toBe(ids[20]);
    expect(listed.at(-1)?.runId).toBe(ids[1]);
    expect(listed.every((item) => item.state === "done")).toBe(true);
  });

  it("checks blanks in nested macros before opening any device", async () => {
    const inner = macro("inner", "Inner", [{ kind: "fill", target: { role: "textbox", name: "Name" }, text: "{{name}}" }], {
      devices: [{ id: "shop", kind: "browser" }],
    });
    const outer = macro("outer", "Outer", [
      { kind: "wait", ms: 1 },
      { kind: "macro", macro: "Inner" },
    ]);
    const opened: number[] = [];
    const { runs } = setup({
      macros: [inner, outer],
      openDevice: async () => {
        opened.push(1);
        return fakeDevice();
      },
    });
    const started = await runs.start({ macroId: "outer", devices: [phoneChoice()], params: {} }, { kind: "user", name: "user", riskAllowed: false });
    expect(started).toEqual({ ok: false, error: "Missing parameter name. Pass name in params." });
    expect(opened).toEqual([]);
  });

  it("checks that every device slot has one choice", async () => {
    const task = macro("m1", "Two devices", [{ kind: "wait", ms: 1 }], {
      devices: [{ id: "phone", kind: "phone" }, { id: "shop", kind: "browser" }],
    });
    const { runs } = setup({ macros: [task] });
    const missing = await runs.start({ macroId: "m1", devices: [phoneChoice()] }, { kind: "user", name: "user", riskAllowed: false });
    expect(missing).toEqual({ ok: false, error: "Choose a device for shop." });
    const extra = await runs.start(
      { macroId: "m1", devices: [phoneChoice(), { slot: "shop", device: "browser-1" }, { slot: "tablet", device: "x" }] },
      { kind: "user", name: "user", riskAllowed: false },
    );
    expect(extra).toEqual({ ok: false, error: "There is no device named tablet in this macro." });
    const duplicate = await runs.start(
      { macroId: "m1", devices: [phoneChoice(), phoneChoice(), { slot: "shop", device: "browser-1" }] },
      { kind: "user", name: "user", riskAllowed: false },
    );
    expect(duplicate).toEqual({ ok: false, error: "Choose one device for phone." });
  });

  it("returns the device error and frees the device when opening fails", async () => {
    const task = macro("m1", "Wait", [{ kind: "wait", ms: 1 }]);
    let fail = true;
    const { runs } = setup({
      macros: [task],
      openDevice: async () => {
        if (fail) throw new Error("Browsers and programs are not available in this build.");
        return fakeDevice();
      },
    });
    const failed = await runs.start({ macroId: "m1", devices: [phoneChoice()] }, { kind: "user", name: "user", riskAllowed: false });
    expect(failed.ok).toBe(true);
    if (!failed.ok) return;
    const outcome = await runs.wait(failed.runId);
    expect(outcome).toMatchObject({ state: "failed", error: "Browsers and programs are not available in this build." });
    fail = false;
    const retried = await runs.start({ macroId: "m1", devices: [phoneChoice()] }, { kind: "user", name: "user", riskAllowed: false });
    expect(retried.ok).toBe(true);
    if (retried.ok) await runs.wait(retried.runId);
  });

  it("closes every opened device when the run ends, and when opening a second one fails", async () => {
    const first = fakeDevice("phone", "Phone one");
    const task = macro("m1", "Two slots", [{ kind: "wait", ms: 1 }], {
      devices: [{ id: "one", kind: "phone" }, { id: "two", kind: "phone" }],
    });
    let count = 0;
    const failing = setup({
      macros: [task],
      openDevice: async () => {
        count += 1;
        if (count === 2) throw new Error("No second phone.");
        return first;
      },
    });
    const failed = await failing.runs.start(
      { macroId: "m1", devices: [{ slot: "one", device: "A" }, { slot: "two", device: "B" }] },
      { kind: "user", name: "user", riskAllowed: false },
    );
    expect(failed.ok).toBe(true);
    if (!failed.ok) return;
    const outcome = await failing.runs.wait(failed.runId);
    expect(outcome).toMatchObject({ state: "failed", error: "No second phone." });
    expect(first.calls).toContain("close");

    const second = fakeDevice();
    const { runs } = setup({ macros: [macro("m2", "One", [{ kind: "wait", ms: 1 }])], device: second });
    const started = await runs.start({ macroId: "m2", devices: [phoneChoice()] }, { kind: "user", name: "user", riskAllowed: false });
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    await runs.wait(started.runId);
    expect(second.calls).toContain("close");
  });

  it("keeps a stopped run's devices busy until its call ended and they are closed", async () => {
    let releaseFill: (() => void) | undefined;
    let fillSignal: AbortSignal | undefined;
    const device = fakeDevice();
    device.setLookElements([{ ref: 1, role: "textbox", name: "Name", text: "Name", at: { x: 0.5, y: 0.5 } }]);
    device.setOnFill((signal) => {
      fillSignal = signal;
      return new Promise<void>((_resolve, reject) => {
        releaseFill = () => reject(new Error("Stopped."));
      });
    });
    const task = macro("m1", "Fill", [{ kind: "fill", target: { role: "textbox", name: "Name" }, text: "Ada" }]);
    const { runs } = setup({ macros: [task], device });
    const started = await runs.start({ macroId: "m1", devices: [phoneChoice()] }, { kind: "user", name: "user", riskAllowed: false });
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    while (!device.calls.some((call) => call.startsWith("fill:"))) {
      await Promise.resolve();
    }
    expect(runs.stop(started.runId)).toBe(true);
    expect(runs.get(started.runId)?.state).toBe("stopped");
    expect(fillSignal?.aborted).toBe(true);
    const blocked = await runs.start({ macroId: "m1", devices: [phoneChoice()] }, { kind: "user", name: "user", riskAllowed: false });
    expect(blocked.ok).toBe(false);
    expect(device.calls).not.toContain("close");
    releaseFill?.();
    for (let tries = 0; tries < 20 && !device.calls.includes("close"); tries += 1) {
      await Promise.resolve();
    }
    expect(device.calls).toContain("close");
    await new Promise((resolve) => setImmediate(resolve));
    device.setOnFill(undefined);
    const retried = await runs.start({ macroId: "m1", devices: [phoneChoice()] }, { kind: "user", name: "user", riskAllowed: false });
    expect(retried.ok).toBe(true);
    if (retried.ok) await runs.wait(retried.runId);
  });

  it("can stop while devices are still opening, aborting the signal and closing what opens", async () => {
    const closeGate = deferred();
    const opened = deferred();
    let openSignal: AbortSignal | undefined;
    const closeCalls: string[] = [];
    const task = macro("m1", "Wait", [{ kind: "wait", ms: 1 }]);
    let id = 0;
    const { runs } = setup({
      macros: [task],
      newId: () => `run-${(id += 1)}`,
      openDevice: async (_choice, _slot, _actor, signal) => {
        openSignal = signal;
        opened.resolve();
        await new Promise<void>((resolve) => signal?.addEventListener("abort", () => resolve()));
        return {
          ...fakeDevice("phone", "Phone"),
          close: async () => {
            closeCalls.push("close");
            await closeGate.promise;
          },
        } as MacroDevice;
      },
    });
    const starting = runs.start({ macroId: "m1", devices: [phoneChoice()] }, { kind: "user", name: "user", riskAllowed: false });
    const started = await starting;
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    await opened.promise;
    expect(runs.stop(started.runId)).toBe(true);
    expect(openSignal?.aborted).toBe(true);
    await new Promise((resolve) => setImmediate(resolve));
    expect(closeCalls).toEqual(["close"]);
    closeGate.resolve();
  });

  it("never treats new as a busy device, but refuses the same open browser in two slots", async () => {
    const browser = macro("m1", "Browser", [{ kind: "wait", ms: 1 }], {
      devices: [{ id: "shop", kind: "browser" }],
    });
    const blocked = deferred();
    let opens = 0;
    const { runs } = setup({
      macros: [browser],
      openDevice: async () => {
        opens += 1;
        const device = fakeDevice("browser", `Browser ${opens}`);
        device.setOnTap(() => blocked.promise);
        return device;
      },
    });
    const first = await runs.start(
      { macroId: "m1", devices: [{ slot: "shop", device: "new" }] },
      { kind: "user", name: "user", riskAllowed: false },
    );
    const second = await runs.start(
      { macroId: "m1", devices: [{ slot: "shop", device: "new" }] },
      { kind: "user", name: "user", riskAllowed: false },
    );
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    if (first.ok) await runs.wait(first.runId);
    if (second.ok) await runs.wait(second.runId);

    const both = macro("m2", "Two browsers", [{ kind: "wait", ms: 1 }], {
      devices: [{ id: "one", kind: "browser" }, { id: "two", kind: "browser" }],
    });
    const duplicated = setup({ macros: [both] });
    const refused = await duplicated.runs.start(
      {
        macroId: "m2",
        devices: [
          { slot: "one", device: "browser-1" },
          { slot: "two", device: "browser-1" },
        ],
      },
      { kind: "user", name: "user", riskAllowed: false },
    );
    expect(refused).toEqual({
      ok: false,
      error: "The device browser-1 is chosen for more than one slot. Give each slot its own device.",
    });
    blocked.resolve();
  });

  it("uses the macro snapshot taken at the start even when the store changes during the run", async () => {
    const gate = deferred();
    const device = fakeDevice();
    device.setOnTap(() => gate.promise);
    const innerOld = macro("inner", "Inner", [{ kind: "tap", position: { x: 0.4, y: 0.5 } }]);
    const innerNew = macro("inner", "Inner", [{ kind: "type", text: "changed" }]);
    const outer = macro("outer", "Outer", [
      { kind: "tap", position: { x: 0.1, y: 0.5 } },
      { kind: "macro", macro: "Inner" },
    ]);
    const { runs, store } = setup({ macros: [innerOld, outer], device });
    const started = await runs.start({ macroId: "outer", devices: [phoneChoice()] }, { kind: "user", name: "user", riskAllowed: false });
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    while (device.calls.filter((call) => call === "tap").length === 0) {
      await Promise.resolve();
    }
    store.update("inner", { steps: innerNew.steps }, "claude-code");
    gate.resolve();
    await runs.wait(started.runId);
    expect(device.calls.filter((call) => call === "tap")).toHaveLength(2);
    expect(device.calls.some((call) => call.startsWith("type:"))).toBe(false);
  });
});
