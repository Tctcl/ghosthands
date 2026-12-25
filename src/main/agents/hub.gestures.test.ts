import { describe, expect, it, vi } from "vitest";
import type { AgentsEvent } from "../../shared/agents.js";
import type { ScreenInput } from "../../shared/screen.js";
import type { AdbRunner } from "../adb.js";
import { AgentHub, AgentError, type ScreenControl } from "./hub.js";
import { createSession } from "./identity.js";

const DEVICES = "List of devices attached\nSERIAL1  device model:Pixel_8\n";
const AWAKE = "Power Manager State:\n  mWakefulness=Awake\n";

function setup(options: { pins?: ReadonlyMap<string, string> } = {}) {
  const events: AgentsEvent[] = [];
  const inputs: ScreenInput[] = [];
  const sleeps: number[] = [];
  const pasted: string[] = [];
  let sleepHook: ((ms: number, call: number) => void) | undefined;
  let inputHook: ((input: ScreenInput, call: number) => void) | undefined;
  let sleepCalls = 0;
  let inputCalls = 0;
  const runAdb = vi.fn<AdbRunner>(async (args) => {
    if (args[0] === "devices") return Buffer.from(DEVICES);
    if (args.includes("power")) return Buffer.from(AWAKE);
    if (args.includes("window")) {
      return Buffer.from(`  isKeyguardShowing=${String(!inputs.some((input) => input.kind === "hidText"))}\n`);
    }
    return Buffer.from("");
  });
  const screens: ScreenControl = {
    isRunning: () => true,
    size: () => ({ width: 1080, height: 2400 }),
    waitRunning: async () => undefined,
    input: (_serial, input) => {
      inputCalls += 1;
      inputHook?.(input, inputCalls);
      inputs.push(input);
    },
    startApp: () => undefined,
    wake: () => undefined,
    pasteText: (_serial, text) => pasted.push(text),
  };
  const hub = new AgentHub({
    screens,
    runAdb,
    port: 47110,
    tokenStored: () => "plain",
    send: (event) => {
      events.push(event);
      if (event.kind === "permission") hub.answerPermission(event.prompt.id, true);
      if (event.kind === "capture") hub.captureResult({ id: event.id, ok: true, data: new Uint8Array([0xff, 0xd8]) });
    },
    appendLog: () => undefined,
    screenshotMaxSide: 1280,
    sleep: async (ms) => {
      sleeps.push(ms);
      sleepCalls += 1;
      sleepHook?.(ms, sleepCalls);
    },
    now: () => new Date("2026-01-01T00:00:00Z"),
    ...(options.pins === undefined
      ? {}
      : {
          pins: {
            has: (serial: string) => options.pins?.has(serial) === true,
            get: (serial: string) => options.pins?.get(serial),
          },
        }),
  });
  const agent = hub.openSession(createSession("session-1"), "claude-code");
  return {
    hub,
    agent,
    inputs,
    sleeps,
    pasted,
    setSleepHook: (hook: (ms: number, call: number) => void) => {
      sleepHook = hook;
    },
    setInputHook: (hook: (input: ScreenInput, call: number) => void) => {
      inputHook = hook;
    },
  };
}

function touches(inputs: readonly ScreenInput[]): ScreenInput[] {
  return inputs.filter((input) => input.kind === "touch");
}

interface TouchRecord {
  readonly action: "down" | "move" | "up";
  readonly x: number;
  readonly y: number;
  readonly pointerId: number | undefined;
}

function touchPoints(inputs: readonly ScreenInput[]): TouchRecord[] {
  return inputs.flatMap((input) =>
    input.kind === "touch" ? [{ action: input.action, x: input.x, y: input.y, pointerId: input.pointerId }] : [],
  );
}

describe("running gestures respond to pause and user holds", () => {
  it("stops a swipe when paused, lifts the finger at the last sent point and throws", async () => {
    const fixture = setup();
    fixture.setSleepHook((_ms, call) => {
      if (call === 3) fixture.hub.setPaused(true);
    });
    await expect(
      fixture.hub.swipe(fixture.agent, "SERIAL1", { x: 0, y: 1000 }, { x: 0, y: 200 }, 64),
    ).rejects.toThrow(/paused/);
    const sent = touchPoints(fixture.inputs);
    expect(sent.map((point) => point.action)).toEqual(["down", "move", "up"]);
    expect(sent[2]).toEqual({
      action: "up",
      x: sent[1]?.x,
      y: sent[1]?.y,
      pointerId: sent[1]?.pointerId,
    });
  });

  it("stops an agent swipe when the user takes the device, lifts the finger and throws", async () => {
    const fixture = setup();
    fixture.setSleepHook((_ms, call) => {
      if (call === 3) fixture.hub.noteUserInput("SERIAL1");
    });
    await expect(
      fixture.hub.swipe(fixture.agent, "SERIAL1", { x: 0, y: 1000 }, { x: 0, y: 200 }, 64),
    ).rejects.toThrow(/held by user/);
    const sent = touchPoints(fixture.inputs);
    expect(sent.map((point) => point.action)).toEqual(["down", "move", "up"]);
    expect(sent[2]).toEqual({
      action: "up",
      x: sent[1]?.x,
      y: sent[1]?.y,
      pointerId: sent[1]?.pointerId,
    });
  });

  it("checks a long press in short slices and stops within 100 ms", async () => {
    const fixture = setup();
    fixture.setSleepHook((_ms, call) => {
      if (call === 2) fixture.hub.setPaused(true);
    });
    await expect(
      fixture.hub.longPress(fixture.agent, "SERIAL1", { x: 288, y: 640 }, 1000),
    ).rejects.toThrow(/paused/);
    expect(fixture.sleeps.length).toBeLessThanOrEqual(2);
    expect(fixture.sleeps.every((ms) => ms > 0 && ms <= 100)).toBe(true);
    expect(fixture.sleeps.reduce((total, ms) => total + ms, 0)).toBeLessThanOrEqual(200);
    const sent = touchPoints(fixture.inputs);
    expect(sent.map((point) => point.action)).toEqual(["down", "up"]);
    expect(sent[1]).toEqual({
      action: "up",
      x: sent[0]?.x,
      y: sent[0]?.y,
      pointerId: sent[0]?.pointerId,
    });
  });

  it("stops an agent long press when the user takes the device", async () => {
    const fixture = setup();
    fixture.setSleepHook((_ms, call) => {
      if (call === 2) fixture.hub.noteUserInput("SERIAL1");
    });
    await expect(
      fixture.hub.longPress(fixture.agent, "SERIAL1", { x: 288, y: 640 }, 1000),
    ).rejects.toThrow(/held by user/);
    expect(touches(fixture.inputs).map((input) => (input.kind === "touch" ? input.action : input.kind))).toEqual([
      "down",
      "up",
    ]);
  });

  it("lifts the finger when an error is thrown mid-swipe or mid-long-press", async () => {
    const swipe = setup();
    swipe.setSleepHook((_ms, call) => {
      if (call === 2) throw new Error("sleep failed");
    });
    await expect(
      swipe.hub.swipe(swipe.agent, "SERIAL1", { x: 0, y: 1000 }, { x: 0, y: 200 }, 64),
    ).rejects.toThrow("sleep failed");
    expect(touches(swipe.inputs).map((input) => (input.kind === "touch" ? input.action : input.kind))).toEqual([
      "down",
      "up",
    ]);

    const press = setup();
    press.setSleepHook((_ms, call) => {
      if (call === 2) throw new Error("sleep failed");
    });
    await expect(
      press.hub.longPress(press.agent, "SERIAL1", { x: 288, y: 640 }, 1000),
    ).rejects.toThrow("sleep failed");
    expect(touches(press.inputs).map((input) => (input.kind === "touch" ? input.action : input.kind))).toEqual([
      "down",
      "up",
    ]);
  });

  it("lifts the finger when sending a touch move fails", async () => {
    const fixture = setup();
    fixture.setInputHook((_input, call) => {
      if (call === 2) throw new Error("input failed");
    });
    await expect(
      fixture.hub.swipe(fixture.agent, "SERIAL1", { x: 0, y: 1000 }, { x: 0, y: 200 }, 64),
    ).rejects.toThrow("input failed");
    expect(
      touches(fixture.inputs)
        .filter((input) => input.kind === "touch" && input.action !== "move")
        .map((input) => (input.kind === "touch" ? input.action : input.kind)),
    ).toEqual(["down", "up"]);
  });

  it("stops the unlock swipe when paused or held and never types the PIN", async () => {
    const paused = setup({ pins: new Map([["SERIAL1", "123456"]]) });
    paused.setInputHook((input) => {
      if (input.kind === "touch" && input.action === "down") paused.hub.setPaused(true);
    });
    await expect(paused.hub.unlock(paused.agent, "SERIAL1")).rejects.toThrow(/paused/);
    expect(touches(paused.inputs).map((input) => (input.kind === "touch" ? input.action : input.kind))).toEqual([
      "down",
      "up",
    ]);
    expect(paused.inputs.filter((input) => input.kind === "hidText")).toEqual([]);

    const held = setup({ pins: new Map([["SERIAL1", "123456"]]) });
    held.setInputHook((input) => {
      if (input.kind === "touch" && input.action === "down") held.hub.noteUserInput("SERIAL1");
    });
    await expect(held.hub.unlock(held.agent, "SERIAL1")).rejects.toThrow(/held by user/);
    expect(touches(held.inputs).map((input) => (input.kind === "touch" ? input.action : input.kind))).toEqual([
      "down",
      "up",
    ]);
    expect(held.inputs.filter((input) => input.kind === "hidText")).toEqual([]);
  });

  it("lets the user's own unlock work during a user hold and while agents are paused", async () => {
    const fixture = setup({ pins: new Map([["SERIAL1", "2468"]]) });
    fixture.hub.noteUserInput("SERIAL1");
    fixture.hub.setPaused(true);
    const outcome = await fixture.hub.unlockAsUser("SERIAL1");
    expect(outcome.unlocked).toBe(true);
    expect(fixture.inputs.some((input) => input.kind === "hidText")).toBe(true);
  });

  it("throws AgentError when a gesture is interrupted", async () => {
    const fixture = setup();
    fixture.setSleepHook((_ms, call) => {
      if (call === 2) fixture.hub.setPaused(true);
    });
    const error = await fixture.hub
      .swipe(fixture.agent, "SERIAL1", { x: 0, y: 1000 }, { x: 0, y: 200 }, 64)
      .then(
        () => undefined,
        (caught: unknown) => caught,
      );
    expect(error).toBeInstanceOf(AgentError);
  });
});
