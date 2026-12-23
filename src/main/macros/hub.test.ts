import { describe, expect, it, vi } from "vitest";
import type { AgentsEvent } from "../../shared/agents.js";
import type { MacroStep } from "../../shared/macros.js";
import type { ScreenInput } from "../../shared/screen.js";
import type { AdbRunner } from "../adb.js";
import { AgentHub, type ScreenControl } from "../agents/hub.js";
import { createSession } from "../agents/identity.js";
import { MacroStore, type MacroFiles } from "./store.js";

const DEVICES = "List of devices attached\nSERIAL1  device model:Pixel_8\n";
const AWAKE = "Power Manager State:\n  mWakefulness=Awake\n";
const DUMP = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0">
<node index="0" text="" resource-id="" class="android.widget.FrameLayout" package="com.example" content-desc="" clickable="false" enabled="true" focused="false" scrollable="false" bounds="[0,0][1080,2400]">
<node index="0" text="Search" resource-id="com.example:id/search" class="android.widget.EditText" package="com.example" content-desc="" clickable="true" enabled="true" focused="false" scrollable="false" bounds="[100,100][500,500]" />
</node></hierarchy>`;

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

function setup(options: { allow?: boolean; dump?: boolean } = {}) {
  const events: AgentsEvent[] = [];
  const inputs: ScreenInput[] = [];
  const pasted: string[] = [];
  const log: string[] = [];
  const sleeps: number[] = [];
  const spoken: string[] = [];
  const startApp = vi.fn<(serial: string, name: string) => void>();
  const screens: ScreenControl = {
    isRunning: () => true,
    size: () => ({ width: 1080, height: 2400 }),
    waitRunning: async () => undefined,
    input: (_serial, input) => inputs.push(input),
    startApp,
    wake: () => undefined,
    pasteText: (_serial, text) => pasted.push(text),
  };
  const runAdb = vi.fn<AdbRunner>(async (args) => {
    if (args[0] === "devices") return Buffer.from(DEVICES);
    if (args.includes("power")) return Buffer.from(AWAKE);
    if (args.includes("uiautomator")) return Buffer.from(options.dump === false ? "" : DUMP);
    return Buffer.from("");
  });
  const store = new MacroStore(new MemoryFiles());
  const hub = new AgentHub({
    screens,
    runAdb,
    port: 47110,
    tokenStored: () => "plain",
    send: (event) => {
      events.push(event);
      if (event.kind === "permission") hub.answerPermission(event.prompt.id, options.allow ?? true);
      if (event.kind === "capture") hub.captureResult({ id: event.id, ok: true, data: new Uint8Array([0xff, 0xd8]) });
    },
    appendLog: (line) => log.push(line),
    screenshotMaxSide: 1280,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    now: () => new Date("2026-01-01T00:00:00Z"),
    macros: store,
    speak: async (text) => {
      spoken.push(text);
    },
  });
  const agent = hub.openSession(createSession("session-1"), "claude-code");
  return { hub, agent, events, inputs, pasted, log, sleeps, startApp, spoken };
}

const STEPS: readonly MacroStep[] = [
  { kind: "tap", target: { resourceId: "com.example:id/search" }, position: { x: 0.9, y: 0.9 } },
  { kind: "type", text: "latte {{size}}" },
  { kind: "wait", ms: 777 },
  { kind: "key", key: "back" },
  { kind: "launch_app", package: "com.example.coffee" },
];

describe("macros through the hub", () => {
  it("refuses an agent without control permission before running any step", async () => {
    const { hub, agent, events, inputs } = setup({ allow: false });
    hub.saveMacro("user", "Order coffee", STEPS);
    await expect(hub.runMacro(agent, undefined, "Order coffee", { size: "large" })).rejects.toThrow(
      /did not allow claude-code to control Pixel 8/,
    );
    expect(inputs).toEqual([]);
    expect(events.some((event) => event.kind === "permission" && event.prompt.capability === "control")).toBe(true);
  });

  it("runs steps with target matching, a labelled cursor, the device lock and a redacted log", async () => {
    const { hub, agent, events, inputs, log, sleeps, startApp } = setup();
    hub.saveMacro("user", "Order coffee", STEPS);
    const result = await hub.runMacro(agent, undefined, "order COFFEE", { size: "large" });

    expect(result).toMatchObject({
      macroId: expect.any(String),
      macroName: "Order coffee",
      completed: true,
      stepsRun: 5,
      totalSteps: 5,
      serial: "SERIAL1",
    });
    // Target bounds [100,100][500,500] -> centre (300, 300), not the stored (0.9, 0.9) fallback.
    expect(inputs.slice(0, 2)).toEqual([
      { kind: "touch", action: "down", x: 300, y: 300, pointerId: 1 },
      { kind: "touch", action: "up", x: 300, y: 300, pointerId: 1 },
    ]);
    expect(inputs).toContainEqual({ kind: "text", text: "latte large" });
    expect(inputs).toContainEqual({ kind: "key", keycode: 4, ctrl: false });
    expect(startApp).toHaveBeenCalledWith("SERIAL1", "com.example.coffee");
    expect(sleeps).toContain(777);

    const actions = events.filter((event) => event.kind === "action");
    expect(actions.some((event) => event.kind === "action" && event.action.kind === "tap" && event.action.label === "Order coffee" && event.action.agentName === "claude-code")).toBe(true);
    const entry = JSON.parse(log[0] ?? "{}");
    expect(entry).toMatchObject({ agentName: "claude-code", tool: "run_macro", summary: "ran macro Order coffee", ok: true });
    expect(log.join("")).not.toContain("latte large");
    expect(JSON.stringify(events)).not.toContain("latte large");
  });

  it("runs a rescue macro with a modified key, a voice step and a visible checkpoint", async () => {
    const { hub, inputs, spoken } = setup();
    hub.saveMacro("user", "Dead screen rescue", [
      { kind: "key", key: "right", modifiers: { alt: true } },
      { kind: "voice", text: "Hey Google, open developer options" },
      { kind: "checkpoint", text: "search" },
    ]);
    const result = await hub.runMacroAsUser(undefined, "Dead screen rescue");
    expect(result.completed).toBe(true);
    expect(inputs).toContainEqual({ kind: "hidKey", key: "right", modifiers: { alt: true } });
    expect(spoken).toEqual(["Hey Google, open developer options"]);
  });

  it("stops at a checkpoint when the expected text is not on screen", async () => {
    const { hub } = setup();
    hub.saveMacro("user", "Dead screen rescue", [{ kind: "checkpoint", text: "Developer options" }]);
    const result = await hub.runMacroAsUser(undefined, "Dead screen rescue");
    expect(result.completed).toBe(false);
    expect(result.failedStep).toMatchObject({ index: 1, kind: "checkpoint" });
  });

  it("refuses everything while paused", async () => {
    const { hub, agent, inputs } = setup();
    hub.saveMacro("user", "Order coffee", STEPS);
    hub.setPaused(true);
    await expect(hub.runMacro(agent, undefined, "Order coffee")).rejects.toThrow(/paused/);
    expect(inputs).toEqual([]);
  });

  it("runs for the user without a permission prompt and logs it as you", async () => {
    const { hub, events, log, inputs } = setup({ allow: false });
    hub.saveMacro("user", "Order coffee", STEPS);
    const result = await hub.runMacroAsUser(undefined, "Order coffee", { size: "small" });
    expect(result.completed).toBe(true);
    expect(inputs.length).toBeGreaterThan(0);
    expect(events.some((event) => event.kind === "permission")).toBe(false);
    expect(JSON.parse(log[0] ?? "{}")).toMatchObject({ agentName: "you", tool: "run_macro", ok: true });
    expect(events.some((event) => event.kind === "action" && event.action.agentName === "you")).toBe(true);
  });

  it("lets the user's macro run through user-only and user-input holds while agents stay blocked", async () => {
    const { hub, agent, inputs } = setup();
    hub.saveMacro("user", "Order coffee", STEPS);

    hub.noteUserInput("SERIAL1");
    const held = await hub.runMacroAsUser("SERIAL1", "Order coffee", { size: "small" });
    expect(held.completed).toBe(true);
    expect(inputs.length).toBeGreaterThan(0);
    await expect(hub.runMacro(agent, "SERIAL1", "Order coffee", { size: "small" })).rejects.toThrow(/held by user/);

    inputs.length = 0;
    hub.setControlMode("SERIAL1", "you");
    const userOnly = await hub.runMacroAsUser("SERIAL1", "Order coffee", { size: "small" });
    expect(userOnly.completed).toBe(true);
    expect(inputs.length).toBeGreaterThan(0);
    await expect(hub.runMacro(agent, "SERIAL1", "Order coffee", { size: "small" })).rejects.toThrow(
      /user-only control mode/,
    );

    inputs.length = 0;
    hub.setPaused(true);
    await expect(hub.runMacroAsUser("SERIAL1", "Order coffee", { size: "small" })).rejects.toThrow(/paused/);
    expect(inputs).toEqual([]);
  });

  it("types plain ASCII multi-line macro text with Enter keys instead of the clipboard", async () => {
    const { hub, inputs, pasted } = setup();
    hub.saveMacro("user", "Two lines", [{ kind: "type", text: "one\ntwo" }]);
    const result = await hub.runMacroAsUser(undefined, "Two lines");
    expect(result.completed).toBe(true);
    expect(pasted).toEqual([]);
    expect(inputs).toEqual([
      { kind: "text", text: "one" },
      { kind: "key", keycode: 66, ctrl: false },
      { kind: "text", text: "two" },
    ]);
  });

  it("pastes macro text that contains non-ASCII characters", async () => {
    const { hub, inputs, pasted } = setup();
    hub.saveMacro("user", "Emoji", [{ kind: "type", text: "héllo" }]);
    const result = await hub.runMacroAsUser(undefined, "Emoji");
    expect(result.completed).toBe(true);
    expect(pasted).toEqual(["héllo"]);
    expect(inputs).toEqual([]);
  });

  it("stops at a failed step and logs the run as failed", async () => {
    const { hub, agent, inputs, log } = setup();
    hub.saveMacro("user", "Broken", [
      { kind: "tap", position: { x: 0.5, y: 0.5 } },
      { kind: "type", text: "{{missing}}" },
      { kind: "key", key: "home" },
    ]);
    const result = await hub.runMacro(agent, undefined, "Broken");
    expect(result).toMatchObject({
      completed: false,
      stepsRun: 1,
      totalSteps: 3,
      failedStep: { index: 2, kind: "type", error: "Missing parameter missing. Pass missing in params." },
    });
    expect(inputs).toHaveLength(2);
    expect(JSON.parse(log[0] ?? "{}")).toMatchObject({ tool: "run_macro", summary: "ran macro Broken", ok: false });
  });

  it("finds the target element under a recorded point for the recorder", async () => {
    const { hub } = setup();
    expect(await hub.macroTargetAt("SERIAL1", { x: 0.28, y: 0.12 })).toEqual({ resourceId: "com.example:id/search" });
    const failed = setup({ dump: false });
    expect(await failed.hub.macroTargetAt("SERIAL1", { x: 0.28, y: 0.12 })).toBeUndefined();
  });

  it("saves macros made by an agent with its name and keeps them valid", () => {
    const { hub, agent } = setup();
    const saved = hub.saveMacro(agent.nickname, "Agent order", [{ kind: "wait", ms: 100 }]);
    expect(saved.createdBy).toBe("claude-code");
    expect(hub.listMacros()).toEqual([saved]);
    const updated = hub.updateMacro(saved.id, { name: "Renamed" });
    expect(updated).toMatchObject({ id: saved.id, name: "Renamed", createdBy: "claude-code" });
    expect(hub.deleteMacro(saved.id)).toBe(true);
    expect(hub.listMacros()).toEqual([]);
    expect(() => hub.saveMacro("user", " ", [{ kind: "wait", ms: 10 }])).toThrow(/not valid/);
  });
});
