import { describe, expect, it, vi } from "vitest";
import type { AgentsEvent } from "../../shared/agents.js";
import type { ScreenInput } from "../../shared/screen.js";
import type { AdbRunner } from "../adb.js";
import { AgentHub, type ScreenControl } from "./hub.js";
import { createSession } from "./identity.js";

const DEVICES = "List of devices attached\nSERIAL1  device model:Pixel_8\nSERIAL2  device model:Pixel_6\n";

async function flush(): Promise<void> {
  await new Promise<void>((resolve) => setImmediate(resolve));
}
const BATTERY = `Current Battery Service state:
  AC powered: false
  USB powered: true
  Wireless powered: false
  status: 2
  level: 85
  scale: 100
  temperature: 295
`;
const POWER = "Power Manager State:\n  mWakefulness=Awake\n";
const WINDOW = "WINDOW MANAGER WINDOWS (dumpsys window windows)\n  isKeyguardShowing=false\n";

interface InputRecord {
  readonly serial: string;
  readonly display: string;
  readonly input: ScreenInput;
}

function setup(
  options: {
    devices?: string;
    allow?: boolean;
    running?: (serial: string, display: string) => boolean;
    onInput?: (input: ScreenInput) => void;
  } = {},
) {
  const events: AgentsEvent[] = [];
  const inputs: InputRecord[] = [];
  const log: string[] = [];
  const waits: Array<() => void> = [];
  const sizes: Readonly<Record<string, { readonly width: number; readonly height: number }>> = {
    SERIAL1: { width: 1000, height: 2000 },
    SERIAL2: { width: 720, height: 1280 },
  };
  const runAdb = vi.fn<AdbRunner>(async (args) => {
    if (args[0] === "devices") return Buffer.from(options.devices ?? DEVICES);
    const service = args[4];
    if (service === "battery") return Buffer.from(BATTERY);
    if (service === "power") return Buffer.from(POWER);
    if (service === "window") return Buffer.from(WINDOW);
    return Buffer.from("");
  });
  const screens: ScreenControl = {
    isRunning: (serial, display = "main") => (options.running ?? (() => true))(serial, display),
    size: (serial) => sizes[serial],
    waitRunning: async () => undefined,
    input: (serial, input, display = "main") => {
      options.onInput?.(input);
      inputs.push({ serial, display, input });
    },
    startApp: vi.fn<(serial: string, name: string) => void>(),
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
    },
    appendLog: (line) => log.push(line),
    screenshotMaxSide: 1280,
    sleep: () =>
      new Promise<void>((resolve) => {
        waits.push(resolve);
      }),
    now: () => new Date("2026-12-21T12:00:00.000Z"),
  });
  const agent = hub.openSession(createSession("session-1"), "claude-code");
  const releaseWaits = () => {
    for (const resolve of waits.splice(0)) resolve();
  };
  return { hub, agent, events, inputs, log, waits, releaseWaits, runAdb };
}

describe("broadcastInputAsUser", () => {
  it("maps normalized taps to each target's own video size and logs each phone", async () => {
    const { hub, inputs, log, releaseWaits } = setup();
    const pending = hub.broadcastInputAsUser(
      [
        { serial: "SERIAL1" },
        { serial: "SERIAL2", display: "room-1" },
      ],
      { kind: "tap", point: { x: 0.5, y: 0.25 } },
    );
    await flush();
    expect(inputs).toEqual([
      { serial: "SERIAL1", display: "main", input: { kind: "touch", action: "down", x: 500, y: 500 } },
      { serial: "SERIAL2", display: "room-1", input: { kind: "touch", action: "down", x: 360, y: 320 } },
    ]);
    releaseWaits();
    const outcome = await pending;
    expect(outcome.results).toEqual([
      { serial: "SERIAL1", display: "main", ok: true },
      { serial: "SERIAL2", display: "room-1", ok: true },
    ]);
    expect(inputs).toHaveLength(4);
    expect(inputs[2]).toEqual({
      serial: "SERIAL1",
      display: "main",
      input: { kind: "touch", action: "up", x: 500, y: 500 },
    });
    expect(inputs[3]).toEqual({
      serial: "SERIAL2",
      display: "room-1",
      input: { kind: "touch", action: "up", x: 360, y: 320 },
    });
    expect(log).toHaveLength(2);
    for (const line of log) {
      expect(JSON.parse(line)).toMatchObject({
        agentName: "you",
        tool: "broadcast_input",
        ok: true,
        summary: "broadcast tap at 50%, 25%",
      });
    }
  });

  it("sends keys and typed text to every target and never logs the typed text", async () => {
    const { hub, inputs, log } = setup();
    const keyOutcome = await hub.broadcastInputAsUser(
      [{ serial: "SERIAL1" }, { serial: "SERIAL2" }],
      { kind: "key", keycode: 4, ctrl: false },
    );
    expect(keyOutcome.results.every((result) => result.ok)).toBe(true);
    expect(inputs).toEqual([
      { serial: "SERIAL1", display: "main", input: { kind: "key", keycode: 4, ctrl: false } },
      { serial: "SERIAL2", display: "main", input: { kind: "key", keycode: 4, ctrl: false } },
    ]);

    inputs.length = 0;
    await hub.broadcastInputAsUser(
      [{ serial: "SERIAL1" }, { serial: "SERIAL2" }],
      { kind: "text", text: "hunter2" },
    );
    expect(inputs).toEqual([
      { serial: "SERIAL1", display: "main", input: { kind: "text", text: "hunter2" } },
      { serial: "SERIAL2", display: "main", input: { kind: "text", text: "hunter2" } },
    ]);
    expect(log).toHaveLength(4);
    expect(log.join("\n")).not.toContain("hunter2");
    expect(JSON.parse(log[2] ?? "{}")).toMatchObject({ summary: "broadcast typed 7 characters" });
  });

  it("types plain ASCII multi-line broadcast text with Enter keys instead of the clipboard", async () => {
    const { hub, inputs, log } = setup();
    await hub.broadcastInputAsUser(
      [{ serial: "SERIAL1" }, { serial: "SERIAL2" }],
      { kind: "text", text: "one\ntwo" },
    );
    expect(inputs).toEqual([
      { serial: "SERIAL1", display: "main", input: { kind: "text", text: "one" } },
      { serial: "SERIAL1", display: "main", input: { kind: "key", keycode: 66, ctrl: false } },
      { serial: "SERIAL1", display: "main", input: { kind: "text", text: "two" } },
      { serial: "SERIAL2", display: "main", input: { kind: "text", text: "one" } },
      { serial: "SERIAL2", display: "main", input: { kind: "key", keycode: 66, ctrl: false } },
      { serial: "SERIAL2", display: "main", input: { kind: "text", text: "two" } },
    ]);
    expect(log).toHaveLength(2);
    expect(log.join("\n")).not.toContain("one\ntwo");
    expect(JSON.parse(log[0] ?? "{}")).toMatchObject({ summary: "broadcast typed 7 characters" });
  });

  it("uses each screen's own lock so two broadcasts on one screen do not interleave", async () => {
    const { hub, inputs, releaseWaits } = setup();
    const first = hub.broadcastInputAsUser([{ serial: "SERIAL1" }], {
      kind: "tap",
      point: { x: 0.1, y: 0.1 },
    });
    await flush();
    const second = hub.broadcastInputAsUser([{ serial: "SERIAL1" }], {
      kind: "tap",
      point: { x: 0.9, y: 0.9 },
    });
    await flush();
    expect(inputs).toHaveLength(1);
    releaseWaits();
    await flush();
    expect(inputs.map(({ input }) => (input.kind === "touch" ? input.action : input.kind))).toEqual([
      "down",
      "up",
      "down",
    ]);
    releaseWaits();
    await Promise.all([first, second]);
    expect(inputs.at(-1)?.input).toMatchObject({ kind: "touch", action: "up", x: 900, y: 1800 });
  });

  it("lifts the finger when a broadcast tap fails mid-gesture", async () => {
    let calls = 0;
    const { hub, inputs, releaseWaits } = setup({
      onInput: () => {
        calls += 1;
        if (calls === 2) throw new Error("input failed");
      },
    });
    const pending = hub.broadcastInputAsUser([{ serial: "SERIAL1" }], {
      kind: "tap",
      point: { x: 0.5, y: 0.25 },
    });
    await flush();
    releaseWaits();
    const outcome = await pending;
    expect(outcome.results).toEqual([
      { serial: "SERIAL1", display: "main", ok: false, error: "input failed" },
    ]);
    expect(inputs.map(({ input }) => (input.kind === "touch" ? input.action : input.kind))).toEqual(["down", "up"]);
    expect(inputs[1]?.input).toMatchObject({ kind: "touch", action: "up", x: 500, y: 500 });
  });

  it("keeps going when one target's screen is not running and logs the failure", async () => {
    const { hub, inputs, log } = setup({
      running: (serial) => serial !== "SERIAL2",
    });
    const outcome = await hub.broadcastInputAsUser(
      [{ serial: "SERIAL1" }, { serial: "SERIAL2" }],
      { kind: "hidText", text: "1234" },
    );
    expect(outcome.results).toEqual([
      { serial: "SERIAL1", display: "main", ok: true },
      {
        serial: "SERIAL2",
        display: "main",
        ok: false,
        error: "The screen is not running. Open the screen and try again.",
      },
    ]);
    expect(inputs).toEqual([{ serial: "SERIAL1", display: "main", input: { kind: "hidText", text: "1234" } }]);
    expect(log.map((line) => JSON.parse(line).ok).toSorted()).toEqual([false, true]);
  });
});

describe("device health in the hub", () => {
  it("returns health for a user without a permission prompt or log entry", async () => {
    const { hub, events, log } = setup();
    const health = await hub.healthForUser();
    expect(health).toHaveLength(2);
    expect(health[0]).toMatchObject({
      serial: "SERIAL1",
      connected: true,
      transport: "usb",
      battery: { level: 85, temperatureCelsius: 29.5, charging: true },
      screen: { wakefulness: "Awake", locked: false },
    });
    expect(events.some((event) => event.kind === "permission")).toBe(false);
    expect(log).toEqual([]);
  });

  it("asks view permission for a ready device, logs the read and includes the last error", async () => {
    const { hub, agent, events, log } = setup();
    hub.noteDeviceError("SERIAL1", "The screen stopped.");
    const health = await hub.deviceHealth(agent, "SERIAL1");
    expect(health[0]).toMatchObject({ serial: "SERIAL1", lastError: "The screen stopped." });
    expect(events.filter((event) => event.kind === "permission")).toHaveLength(1);
    expect(log).toHaveLength(1);
    expect(JSON.parse(log[0] ?? "{}")).toMatchObject({
      agentName: "claude-code",
      tool: "health",
      summary: "checked the device health",
      ok: true,
    });
    hub.clearDeviceError("SERIAL1");
    expect((await hub.deviceHealth(agent, "SERIAL1"))[0]?.lastError).toBeUndefined();
  });

  it("reports unauthorized devices without reading them and rejects an unknown serial", async () => {
    const { hub, agent, log } = setup({
      devices: "List of devices attached\nSERIAL1  unauthorized model:Pixel_8\n",
    });
    const health = await hub.deviceHealth(agent);
    expect(health).toEqual([
      {
        serial: "SERIAL1",
        state: "unauthorized",
        connected: false,
        transport: "usb",
        screen: {},
        battery: {},
      },
    ]);
    expect(log).toEqual([]);
    await expect(hub.deviceHealth(agent, "MISSING")).rejects.toThrow("No device MISSING");
  });
});
