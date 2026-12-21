import { describe, expect, it, vi } from "vitest";
import type { AgentsEvent } from "../../shared/agents.js";
import type { MacroRunResult } from "../../shared/macros.js";
import type { ScreenInput } from "../../shared/screen.js";
import type { AdbRunner } from "../adb.js";
import { AgentHub, type ScreenControl } from "../agents/hub.js";
import { createSession } from "../agents/identity.js";
import { runMacroBulk } from "./bulk.js";
import { MacroStore, type MacroFiles } from "./store.js";

function result(macroName: string, completed: boolean): MacroRunResult {
  return { macroId: "m1", macroName, completed, stepsRun: completed ? 1 : 0, totalSteps: 1 };
}

describe("runMacroBulk", () => {
  it("starts every screen in parallel, keeps input order and isolates failures", async () => {
    const started: string[] = [];
    const gates = new Map<string, () => void>();
    const running = runMacroBulk(
      [{ serial: "A" }, { serial: "B", display: "room-1" }, { serial: "C" }],
      (target) => {
        const label = target.display ?? "main";
        started.push(`${target.serial}:${label}`);
        return new Promise<MacroRunResult>((resolve, reject) => {
          gates.set(target.serial, () => {
            if (target.serial === "B") reject(new Error("locked"));
            else resolve(result("Tap", target.serial === "A"));
          });
        });
      },
    );
    // All three runners were invoked before any was allowed to finish.
    expect(started).toEqual(["A:main", "B:room-1", "C:main"]);
    for (const release of gates.values()) release();
    const results = await running;
    expect(results).toEqual([
      { serial: "A", display: "main", ok: true, result: result("Tap", true) },
      { serial: "B", display: "room-1", ok: false, error: "locked" },
      { serial: "C", display: "main", ok: false, result: result("Tap", false) },
    ]);
  });

  it("reports a failed macro step as not ok on that screen only", async () => {
    const failed: MacroRunResult = {
      macroId: "m1",
      macroName: "Broken",
      completed: false,
      stepsRun: 1,
      totalSteps: 2,
      failedStep: { index: 2, kind: "type", error: "Missing parameter x." },
    };
    const results = await runMacroBulk([{ serial: "A" }, { serial: "B" }], async (target) =>
      target.serial === "A" ? result("Broken", true) : failed,
    );
    expect(results.map((item) => [item.serial, item.ok])).toEqual([
      ["A", true],
      ["B", false],
    ]);
    expect(results[1]?.result?.failedStep?.error).toBe("Missing parameter x.");
  });
});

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

const DEVICES = "List of devices attached\nSERIAL1  device model:Pixel_8\nSERIAL2  device model:Pixel_9\n";
const AWAKE = "Power Manager State:\n  mWakefulness=Awake\n";

function setup(options: { allow?: boolean } = {}) {
  const events: AgentsEvent[] = [];
  const inputs: Array<{ readonly serial: string; readonly display: string; readonly input: ScreenInput }> = [];
  const log: string[] = [];
  const runAdb = vi.fn<AdbRunner>(async (args) => {
    if (args[0] === "devices") return Buffer.from(DEVICES);
    if (args.includes("power")) return Buffer.from(AWAKE);
    return Buffer.from("");
  });
  const screens: ScreenControl = {
    isRunning: () => true,
    size: () => ({ width: 1080, height: 2400 }),
    waitRunning: async () => undefined,
    input: (serial, input, display = "main") => {
      inputs.push({ serial, display, input });
    },
    startApp: () => undefined,
    wake: () => undefined,
    pasteText: () => undefined,
  };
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
    sleep: async () => undefined,
    now: () => new Date("2026-01-01T00:00:00Z"),
    macros: new MacroStore(new MemoryFiles()),
  });
  const agent = hub.openSession(createSession("session-1"), "claude-code");
  return { hub, agent, events, inputs, log };
}

describe("bulk macros through the hub", () => {
  it("runs each selected screen through its own permission check, lock, cursor and log entry", async () => {
    const { hub, agent, events, inputs, log } = setup();
    const macro = hub.saveMacro("user", "Tap", [{ kind: "tap", position: { x: 0.5, y: 0.5 } }]);
    const outcome = await hub.runMacroMany(
      agent,
      [{ serial: "SERIAL1" }, { serial: "SERIAL2", display: "room-1" }],
      macro.id,
    );
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.results.map((item) => [item.serial, item.display, item.ok])).toEqual([
      ["SERIAL1", "main", true],
      ["SERIAL2", "room-1", true],
    ]);
    expect(inputs.some((item) => item.serial === "SERIAL1" && item.display === "main")).toBe(true);
    expect(inputs.some((item) => item.serial === "SERIAL2" && item.display === "room-1")).toBe(true);
    const actions = events.filter((event) => event.kind === "action");
    expect(actions.some((event) => event.kind === "action" && event.action.serial === "SERIAL1" && event.action.display === "main" && event.action.label === "Tap")).toBe(true);
    expect(actions.some((event) => event.kind === "action" && event.action.serial === "SERIAL2" && event.action.display === "room-1" && event.action.label === "Tap")).toBe(true);
    expect(log).toHaveLength(2);
    expect(log.map((line) => JSON.parse(line))).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ serial: "SERIAL1", display: "main", tool: "run_macro", ok: true }),
        expect.objectContaining({ serial: "SERIAL2", display: "room-1", tool: "run_macro", ok: true }),
      ]),
    );
  });

  it("refuses each screen without control permission and touches none of them", async () => {
    const { hub, agent, inputs, events } = setup({ allow: false });
    const macro = hub.saveMacro("user", "Tap", [{ kind: "tap", position: { x: 0.5, y: 0.5 } }]);
    const outcome = await hub.runMacroMany(
      agent,
      [{ serial: "SERIAL1" }, { serial: "SERIAL2", display: "room-1" }],
      macro.id,
    );
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.results.every((item) => !item.ok && item.error?.includes("did not allow"))).toBe(true);
    expect(inputs).toEqual([]);
    // One prompt per device, both refused before any touch is injected.
    expect(events.filter((event) => event.kind === "permission")).toHaveLength(2);
  });
});
