import { describe, expect, it, vi } from "vitest";
import type { AgentsEvent } from "../../shared/agents.js";
import type { ScreenInput } from "../../shared/screen.js";
import type { AdbRunner } from "../adb.js";
import { AgentHub, type ScreenControl } from "./hub.js";
import { createSession } from "./identity.js";

const DEVICES = "List of devices attached\nSERIAL1  device model:Pixel_8\n";
const AWAKE = "Power Manager State:\n  mWakefulness=Awake\n";

function setup() {
  const events: AgentsEvent[] = [];
  const inputs: ScreenInput[] = [];
  let time = Date.parse("2026-01-01T00:00:00Z");
  const runAdb = vi.fn<AdbRunner>(async (args) => {
    if (args[0] === "devices") return Buffer.from(DEVICES);
    if (args.includes("power")) return Buffer.from(AWAKE);
    return Buffer.from("");
  });
  const screens: ScreenControl = {
    isRunning: () => true,
    size: () => ({ width: 1080, height: 2400 }),
    waitRunning: async () => undefined,
    input: (_serial, input) => inputs.push(input),
    startApp: () => undefined,
    wake: () => undefined,
    pasteText: () => undefined,
  };
  const hub = new AgentHub({
    screens,
    runAdb,
    port: 47110,
    send: (event) => {
      events.push(event);
      if (event.kind === "permission") hub.answerPermission(event.prompt.id, true);
      if (event.kind === "capture") hub.captureResult({ id: event.id, ok: true, data: new Uint8Array([0xff, 0xd8]) });
    },
    appendLog: () => undefined,
    screenshotMaxSide: 1280,
    sleep: async () => undefined,
    now: () => new Date(time),
  });
  const agent = hub.openSession(createSession("session-1"), "claude-code");
  return {
    hub,
    agent,
    events,
    inputs,
    advance: (ms: number) => {
      time += ms;
    },
  };
}

describe("control state in the hub", () => {
  it("blocks agents in user-only mode while reads still work", async () => {
    const { hub, agent, events } = setup();
    hub.setControlMode("SERIAL1", "you");
    await expect(hub.tap(agent, "SERIAL1", { x: 288, y: 640 })).rejects.toThrow(/held by user/);
    const shot = await hub.screenshot(agent, "SERIAL1");
    expect(shot.device.serial).toBe("SERIAL1");
    expect(events.some((event) => event.kind === "control" && event.state.devices[0]?.mode === "you")).toBe(true);
    expect(hub.controlState("SERIAL1")).toMatchObject({ serial: "SERIAL1", mode: "you", heldByUser: true });
  });

  it("holds agents for two seconds after the user acts, then releases them", async () => {
    const { hub, agent, inputs, advance } = setup();
    hub.noteUserInput("SERIAL1");
    await expect(hub.tap(agent, "SERIAL1", { x: 288, y: 640 })).rejects.toThrow(/held by user/);
    expect(inputs).toEqual([]);
    advance(1_999);
    await expect(hub.tap(agent, "SERIAL1", { x: 288, y: 640 })).rejects.toThrow(/held by user/);
    advance(1);
    expect(hub.controlState("SERIAL1")).toMatchObject({ serial: "SERIAL1", mode: "shared", heldByUser: false });
    await hub.tap(agent, "SERIAL1", { x: 288, y: 640 });
    expect(inputs).toHaveLength(2);
  });

  it("allows agents in agents mode and switches modes with control events", () => {
    const { hub, events } = setup();
    expect(hub.setControlMode("SERIAL1", "agents").devices).toContainEqual({
      serial: "SERIAL1",
      mode: "agents",
      heldByUser: false,
      heldUntil: 0,
    });
    expect(hub.controlState("SERIAL1").mode).toBe("agents");
    expect(events.filter((event) => event.kind === "control")).toHaveLength(1);
  });
});
