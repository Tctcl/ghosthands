import { describe, expect, it } from "vitest";
import {
  macroSchema,
  type Macro,
  type MacroDeviceChoice,
  type MacroDeviceSlot,
  type MacroStep,
} from "../../shared/macros.js";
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
}) {
  const progress: Array<{
    readonly runId: string;
    readonly step: number;
    readonly state: string;
    readonly error?: string | undefined;
  }> = [];
  const opened: Array<{ readonly choice: MacroDeviceChoice; readonly slot: MacroDeviceSlot; readonly actor: MacroActor }> = [];
  const store = storeWith(...options.macros);
  const openDevice: OpenMacroDevice = options.openDevice ?? (async (choice, slot, actor) => {
    opened.push({ choice, slot, actor });
    return options.device ?? fakeDevice();
  });
  const runs = new MacroRuns({
    macros: store,
    openDevice,
    send: (item) => progress.push(item),
    ...(options.isPaused === undefined ? {} : { isPaused: options.isPaused }),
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

  it("never allows risk for an agent and reports the agent name", async () => {
    const task = macro("m1", "Order coffee", oneTap);
    const device = fakeDevice();
    const { runs, opened, progress } = setup({ macros: [task], device });
    const started = await runs.start(
      { macroId: "m1", devices: [phoneChoice()] },
      { kind: "agent", name: "claude-code", riskAllowed: true },
    );
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    const finished = await runs.wait(started.runId);
    expect(finished.startedBy).toBe("claude-code");
    expect(opened[0]?.actor.riskAllowed).toBe(false);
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
    expect(failed).toEqual({ ok: false, error: "Browsers and programs are not available in this build." });
    fail = false;
    const retried = await runs.start({ macroId: "m1", devices: [phoneChoice()] }, { kind: "user", name: "user", riskAllowed: false });
    expect(retried.ok).toBe(true);
    if (retried.ok) await runs.wait(retried.runId);
  });
});
