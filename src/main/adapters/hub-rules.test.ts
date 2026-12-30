import { describe, expect, it, vi } from "vitest";
import type { AgentsEvent } from "../../shared/agents.js";
import type { ScreenInput } from "../../shared/screen.js";
import type { AdbRunner } from "../adb.js";
import { AgentHub, type ScreenControl } from "../agents/hub.js";
import { createSession } from "../agents/identity.js";
import type { GameProfileFiles } from "../games/store.js";
import { AdapterStore } from "./store.js";

const PACKAGE = "com.example.game";

const ADAPTER = {
  package: PACKAGE,
  name: "Runner",
  fast: true,
  points: { jump: [0.5, 0.5] },
  screens: {
    fight: {
      when: [{ area: [0, 0, 0.1, 0.1], color: [0, 0, 0] }],
      values: { ready: { read: "color", area: [0, 0.5, 0.1, 0.1], color: [0, 0, 0], looks: 1 } },
      actions: { jump: { do: [{ tap: "jump" }] } },
    },
  },
  rules: [{ when: "ready == true", do: "jump", atMostEveryMs: 50, wait: false }],
};

function setup() {
  const events: AgentsEvent[] = [];
  const inputs: ScreenInput[] = [];
  let now = Date.parse("2026-01-01T00:00:00Z");
  const files = new Map<string, string>();
  const store = new AdapterStore({
    list: () => [...files.keys()],
    read: (name) => files.get(name),
    write: (name, content) => void files.set(name, content),
    remove: (name) => void files.delete(name),
  } satisfies GameProfileFiles);
  store.save(ADAPTER);
  const screens: ScreenControl = {
    isRunning: () => true,
    size: () => ({ width: 1000, height: 2000 }),
    waitRunning: async () => undefined,
    input: (_serial, input) => void inputs.push(input),
    startApp: () => undefined,
    wake: () => undefined,
    pasteText: () => undefined,
  };
  const runAdb = vi.fn<AdbRunner>(async (args) => {
    if (args[0] === "devices") return Buffer.from("List of devices attached\nSERIAL1  device model:Pixel_8\n");
    if (args.includes("power")) return Buffer.from("  mWakefulness=Awake\n");
    if (args.includes("window")) return Buffer.from(`  mCurrentFocus=Window{1 u0 ${PACKAGE}/.Main}\n`);
    return Buffer.from("");
  });
  const hub: AgentHub = new AgentHub({
    screens,
    runAdb,
    port: 47110,
    tokenStored: () => "plain",
    adapters: store,
    sleep: async (ms) => {
      now += ms;
      await new Promise((resolve) => setImmediate(resolve));
    },
    now: () => new Date(now),
    send: (event) => {
      events.push(event);
      if (event.kind === "permission") hub.answerPermission(event.prompt.id, true);
      if (event.kind === "look") {
        const pixels = event.areas.reduce((sum, { width, height }) => sum + width * height, 0);
        hub.captureResult({ id: event.id, ok: true, data: new Uint8Array(pixels * 4) });
      }
    },
    appendLog: () => undefined,
    screenshotMaxSide: 4000,
  });
  const agent = hub.openSession(createSession("session-1"), "claude-code");
  const tick = async (times = 20): Promise<void> => {
    for (let i = 0; i < times; i++) await new Promise((resolve) => setImmediate(resolve));
  };
  const frame = async (): Promise<void> => {
    hub.noteScreenFrame("SERIAL1", "main");
    await tick();
  };
  return { hub, agent, events, inputs, tick, frame };
}

describe("rules in the hub", () => {
  it("looks on hub frames, stops when the user touches the phone and replays without touching it", async () => {
    const { hub, agent, events, inputs, tick, frame } = setup();
    await hub.setRules(agent, undefined, { on: true, seconds: 10 });
    expect(hub.state().runningRules).toHaveLength(1);
    for (let i = 0; i < 8 && !inputs.some((input) => input.kind === "touch" && input.action === "down"); i++) await frame();
    expect(inputs.some((input) => input.kind === "touch" && input.action === "down")).toBe(true);
    await tick(30);
    hub.noteUserInput("SERIAL1");
    expect(hub.state().runningRules).toHaveLength(0);
    const before = inputs.length;
    const looksBefore = events.filter((event) => event.kind === "look").length;
    await tick(30);
    for (let i = 0; i < 5; i++) await frame();
    expect(inputs.length).toBe(before);
    const replay = await hub.rulesReplay(agent, undefined, {}, "main");
    expect(replay.did.length).toBeGreaterThan(0);
    expect(replay.would.length).toBeGreaterThan(0);
    expect(inputs.length).toBe(before);
    expect(events.filter((event) => event.kind === "look").length).toBe(looksBefore);
    hub.closeSession(agent);
    expect((await hub.rulesReplay(agent, undefined, {}, "main")).moments).toEqual([]);
  });
});
