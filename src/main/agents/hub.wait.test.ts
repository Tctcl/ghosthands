import { describe, expect, it } from "vitest";
import type { AgentsEvent } from "../../shared/agents.js";
import type { ScreenInput } from "../../shared/screen.js";
import { SIGNATURE_LENGTH } from "../../shared/screen-signature.js";
import type { AdbRunner } from "../adb.js";
import { executeAction } from "../actions/execute.js";
import { AgentHub, type ScreenControl } from "./hub.js";
import { createSession } from "./identity.js";

const READY = "List of devices attached\nSERIAL1  device model:Pixel_8\n";
const NONE = "List of devices attached\n";
const AWAKE = "Power Manager State:\n  mWakefulness=Awake\n  mIsPowered=true\n";

function frame(fill: number): Uint8Array {
  return new Uint8Array(SIGNATURE_LENGTH).fill(fill);
}

function changedFrame(base: Uint8Array, cells = 100, delta = 80): Uint8Array {
  const next = base.slice();
  for (let index = 0; index < cells; index++) next[index] = (next[index] ?? 0) + delta;
  return next;
}

function setup(
  options: {
    readonly running?: boolean;
    readonly signature?: (call: number) => Uint8Array;
    readonly captureTimeoutMs?: number;
  } = {},
) {
  const events: AgentsEvent[] = [];
  const log: string[] = [];
  const inputs: ScreenInput[] = [];
  let running = options.running ?? true;
  let devices = READY;
  let respondSignature = true;
  let sleepHook: (() => void) | undefined;
  let time = 1000;
  let signatureCalls = 0;
  let onSignatureRequest: (() => void) | undefined;
  let markSignatureRequested: (() => void) | undefined;
  const signatureRequested = new Promise<void>((resolve) => {
    markSignatureRequested = resolve;
  });
  const screens: ScreenControl = {
    isRunning: () => running,
    size: () => (running ? { width: 1080, height: 2400 } : undefined),
    waitRunning: async () => {
      running = true;
    },
    input: (_serial, input) => inputs.push(input),
    startApp: () => undefined,
    pasteText: () => undefined,
  };
  let deviceChecks = 0;
  const runAdb = (async (args) => {
    if (args[0] === "devices") deviceChecks += 1;
    if (args[0] === "devices") return Buffer.from(devices);
    if (args.includes("power")) return Buffer.from(AWAKE);
    return Buffer.from("");
  }) as AdbRunner;
  const base = frame(100);
  const hub = new AgentHub({
    screens,
    runAdb,
    port: 47110,
    tokenStored: () => "plain",
    send: (event) => {
      events.push(event);
      if (event.kind === "permission") hub.answerPermission(event.prompt.id, true);
      if (event.kind === "signature") {
        onSignatureRequest?.();
        onSignatureRequest = undefined;
        markSignatureRequested?.();
        markSignatureRequested = undefined;
        if (!respondSignature) return;
        signatureCalls += 1;
        const data = (options.signature ?? (() => base))(signatureCalls).slice();
        hub.signatureResult({ id: event.id, ok: true, data });
      }
    },
    appendLog: (line) => log.push(line),
    screenshotMaxSide: 1280,
    ...(options.captureTimeoutMs === undefined ? {} : { captureTimeoutMs: options.captureTimeoutMs }),
    sleep: async (ms) => {
      time += ms;
      sleepHook?.();
    },
    now: () => new Date(time),
  });
  const agent = hub.openSession(createSession("session-1"), "claude");
  return {
    hub,
    agent,
    events,
    log,
    inputs,
    base,
    signatureRequested,
    deviceChecks: () => deviceChecks,
    setRunning: (value: boolean) => {
      running = value;
    },
    setDevices: (value: string) => {
      devices = value;
    },
    setRespondSignature: (value: boolean) => {
      respondSignature = value;
    },
    onSignatureRequest: (hook: () => void) => {
      onSignatureRequest = hook;
    },
    onSleep: (hook: () => void) => {
      sleepHook = hook;
    },
    finishSignatureRequested: () => {
      markSignatureRequested?.();
      markSignatureRequested = undefined;
    },
  };
}

describe("smart waits through the hub", () => {
  it("waits for a screen change and logs it in the activity list", async () => {
    const base = frame(100);
    const fixture = setup({
      signature: (call) => (call === 1 ? base : changedFrame(base)),
    });
    const result = await fixture.hub.waitForChange(fixture.agent, undefined, 2_000);
    expect(result.changed).toBe(true);
    expect(result.elapsed_ms).toBe(200);
    expect(result.difference).toBeCloseTo(100 / SIGNATURE_LENGTH, 6);
    expect(JSON.parse(fixture.log.at(-1) ?? "{}")).toMatchObject({
      tool: "wait_for_change",
      summary: "waited for the screen to change",
      ok: true,
    });
  });

  it("returns changed false on timeout as a normal result", async () => {
    const base = frame(100);
    const fixture = setup({ signature: () => base });
    const result = await fixture.hub.waitForChange(fixture.agent, undefined, 500);
    expect(result).toEqual({ changed: false, elapsed_ms: 500, difference: 0 });
    expect(JSON.parse(fixture.log.at(-1) ?? "{}")).toMatchObject({
      tool: "wait_for_change",
      ok: true,
    });
  });

  it("waits for the screen to stay still for quiet_ms", async () => {
    const base = frame(100);
    const fixture = setup({ signature: () => base });
    const result = await fixture.hub.waitForIdle(fixture.agent, undefined, 800, 3_000);
    expect(result).toEqual({ idle: true, elapsed_ms: 800, difference: 0 });
    expect(JSON.parse(fixture.log.at(-1) ?? "{}")).toMatchObject({
      tool: "wait_for_idle",
      summary: "waited for the screen to be still",
      ok: true,
    });
  });

  it("routes both waits through the shared action executor with defaults", async () => {
    const base = frame(100);
    const fixture = setup({
      signature: (call) => (call <= 2 ? base : changedFrame(base)),
    });
    await expect(executeAction({ hub: fixture.hub, agent: fixture.agent }, "wait_for_change", {})).resolves.toMatchObject({
      changed: true,
    });
    await expect(executeAction({ hub: fixture.hub, agent: fixture.agent }, "wait_for_idle", {})).resolves.toMatchObject({
      idle: true,
      elapsed_ms: 800,
    });
  });

  it("ends the wait at once when the user pauses, including a pending signature request", async () => {
    const fixture = setup({ signature: () => frame(100) });
    fixture.onSleep(() => fixture.hub.setPaused(true));
    await expect(fixture.hub.waitForChange(fixture.agent, undefined, 5_000)).rejects.toThrow(/paused all agents/);

    const pendingFixture = setup({ signature: () => frame(100) });
    pendingFixture.setRespondSignature(false);
    const pending = pendingFixture.hub.waitForChange(pendingFixture.agent, undefined, 5_000);
    await pendingFixture.signatureRequested;
    pendingFixture.hub.setPaused(true);
    await expect(pending).rejects.toThrow(/paused all agents/);
  });

  it("ends the wait when the screen is closed", async () => {
    const fixture = setup({ signature: () => frame(100) });
    fixture.onSleep(() => fixture.setRunning(false));
    await expect(fixture.hub.waitForChange(fixture.agent, undefined, 5_000)).rejects.toThrow(
      /The screen is not running\. Open the screen and try again\./,
    );
  });

  it("ends the wait when the device disconnects", async () => {
    const fixture = setup({ signature: () => frame(100) });
    let sleeps = 0;
    fixture.onSleep(() => {
      sleeps += 1;
      if (sleeps === 1) fixture.setDevices(NONE);
    });
    await expect(fixture.hub.waitForChange(fixture.agent, undefined, 5_000)).rejects.toThrow(/No device SERIAL1/);
  });

  it("opens a closed screen before waiting", async () => {
    const fixture = setup({ running: false });
    await expect(fixture.hub.waitForIdle(fixture.agent, undefined, 800, 3_000)).resolves.toMatchObject({ idle: true });
    expect(fixture.events.some((event) => event.kind === "openScreen")).toBe(true);
  });

  it("asks adb about the device every two seconds, not at every poll", async () => {
    const fixture = setup();
    await fixture.hub.waitForChange(fixture.agent, undefined, 10_000);
    expect(fixture.deviceChecks()).toBeGreaterThanOrEqual(4);
    expect(fixture.deviceChecks()).toBeLessThanOrEqual(7);
  });

  it("never asks the user for permission to use their own phone", async () => {
    const fixture = setup();
    const user = { id: "user", nickname: "you", slot: 1 };
    await fixture.hub.waitForChange(user, undefined, 500);
    expect(fixture.events.some((event) => event.kind === "permission")).toBe(false);
  });

  it("rejects a screen signature of the wrong size", async () => {
    const fixture = setup({
      signature: () => new Uint8Array(10),
    });
    await expect(fixture.hub.waitForChange(fixture.agent, undefined, 5_000)).rejects.toThrow(/wrong size/);
  });

  it("times out when the window never returns a signature", async () => {
    const fixture = setup({ signature: () => frame(100), captureTimeoutMs: 20 });
    fixture.setRespondSignature(false);
    await expect(fixture.hub.waitForChange(fixture.agent, undefined, 5_000)).rejects.toThrow(
      /didn't return a screen signature in time/,
    );
  });
});
