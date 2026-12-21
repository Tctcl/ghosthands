import { describe, expect, it, vi } from "vitest";
import type { AgentsEvent } from "../../shared/agents.js";
import type { ScreenInput } from "../../shared/screen.js";
import type { AdbRunner } from "../adb.js";
import type { ScreenStartOptions } from "../screens.js";
import { AgentHub, type ScreenControl } from "./hub.js";
import { createSession } from "./identity.js";

const DEVICES = "List of devices attached\nSERIAL1  device model:Pixel_8\n";
const AWAKE = "Power Manager State:\n  mWakefulness=Awake\n";

async function flush(): Promise<void> {
  await new Promise<void>((resolve) => setImmediate(resolve));
}

function setup(
  options: {
    devices?: string;
    allow?: boolean;
    sdk?: string;
    failDisplays?: readonly string[];
    running?: boolean;
  } = {},
) {
  const events: AgentsEvent[] = [];
  const inputs: Array<{ readonly serial: string; readonly display: string; readonly input: ScreenInput }> = [];
  const waits: Array<() => void> = [];
  const starts: Array<{ readonly serial: string; readonly display: string; readonly options: ScreenStartOptions | undefined }> = [];
  const stopped: Array<{ readonly serial: string; readonly display: string }> = [];
  const startedApps: Array<{ readonly serial: string; readonly display: string; readonly name: string }> = [];
  const runAdb = vi.fn<AdbRunner>(async (args) => {
    if (args[0] === "devices") return Buffer.from(options.devices ?? DEVICES);
    if (args.includes("getprop")) return Buffer.from(options.sdk ?? "33\n");
    if (args.includes("power")) return Buffer.from(AWAKE);
    return Buffer.from("");
  });
  const screens: ScreenControl = {
    isRunning: () => options.running ?? true,
    size: (_serial, display) => ({ width: display === "room-1" ? 720 : 1080, height: 2400 }),
    waitRunning: async (_serial, _timeoutMs, display = "main") => {
      if ((options.failDisplays ?? []).includes(display)) {
        throw new Error("new_display is not supported on this device");
      }
    },
    input: (serial, input, display = "main") => {
      inputs.push({ serial, display, input });
    },
    startApp: (serial, name, display = "main") => {
      startedApps.push({ serial, display, name });
    },
    wake: () => undefined,
    pasteText: () => undefined,
    start: (serial, display = "main", startOptions) => {
      starts.push({ serial, display, options: startOptions });
    },
    stop: (serial, display = "main") => {
      stopped.push({ serial, display });
    },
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
    appendLog: () => undefined,
    screenshotMaxSide: 1280,
    sleep: () =>
      new Promise<void>((resolve) => {
        waits.push(resolve);
      }),
    now: () => new Date("2026-01-01T00:00:00Z"),
  });
  const agent = hub.openSession(createSession("session-1"), "claude-code");
  const releaseWaits = () => {
    for (const resolve of waits.splice(0)) resolve();
  };
  return { hub, agent, events, inputs, waits, releaseWaits, starts, stopped, startedApps };
}

describe("per device+display action locks", () => {
  it("runs main-screen and room actions on one phone in parallel", async () => {
    const { hub, agent, inputs, waits, releaseWaits } = setup();
    const mainTap = hub.tap(agent, undefined, { x: 10, y: 10 });
    const roomTap = hub.tap(agent, undefined, { x: 20, y: 20 }, "room-1");
    await flush();
    expect(waits).toHaveLength(2);
    expect(inputs.map(({ display, input }) => [display, input.kind === "touch" ? input.action : input.kind])).toEqual([
      ["main", "down"],
      ["room-1", "down"],
    ]);
    releaseWaits();
    await Promise.all([mainTap, roomTap]);
    expect(inputs.map(({ display, input }) => [display, input.kind === "touch" ? input.action : input.kind])).toEqual([
      ["main", "down"],
      ["room-1", "down"],
      ["main", "up"],
      ["room-1", "up"],
    ]);
  });

  it("serializes two actions on the same display, including the main display", async () => {
    const { hub, agent, inputs, waits, releaseWaits } = setup();
    const first = hub.tap(agent, undefined, { x: 10, y: 10 });
    const second = hub.tap(agent, undefined, { x: 20, y: 20 });
    await flush();
    expect(waits).toHaveLength(1);
    expect(inputs).toHaveLength(1);
    expect(inputs[0]?.input).toMatchObject({ kind: "touch", action: "down" });
    releaseWaits();
    await flush();
    expect(inputs.map(({ input }) => (input.kind === "touch" ? input.action : input.kind))).toEqual([
      "down",
      "up",
      "down",
    ]);
    expect(waits).toHaveLength(1);
    releaseWaits();
    await Promise.all([first, second]);
    expect(inputs.map(({ input }) => (input.kind === "touch" ? input.action : input.kind))).toEqual([
      "down",
      "up",
      "down",
      "up",
    ]);
  });
});

describe("rooms through the hub", () => {
  it("opens a virtual display with the app option, lists it, and closes only its session", async () => {
    const { hub, agent, events, starts, stopped, starts: startCalls } = setup();
    const room = await hub.openRoom(agent, undefined, "com.example.app");
    expect(room).toEqual({
      id: "room-1",
      serial: "SERIAL1",
      app: "com.example.app",
      display: "room-1",
      fallback: false,
      width: 1080,
      height: 1920,
      dpi: 320,
    });
    expect(startCalls).toEqual([
      {
        serial: "SERIAL1",
        display: "room-1",
        options: { app: "com.example.app", virtualDisplay: { width: 1080, height: 1920, dpi: 320 } },
      },
    ]);
    expect(events.some((event) => event.kind === "openScreen" && event.display === "room-1" && event.room?.id === "room-1")).toBe(true);
    expect(events.some((event) => event.kind === "rooms" && event.rooms.length === 1)).toBe(true);
    expect(events.some((event) => event.kind === "action" && event.action.display === "room-1" && event.action.kind === "launch")).toBe(true);
    expect(starts).toHaveLength(1);
    expect(hub.listRooms()).toEqual([room]);

    await hub.closeRoom(agent, room.id);
    expect(stopped).toContainEqual({ serial: "SERIAL1", display: "room-1" });
    expect(events.some((event) => event.kind === "closeScreen" && event.display === "room-1")).toBe(true);
    expect(hub.listRooms()).toEqual([]);
  });

  it("falls back to the main screen on an older Android version with a clear message", async () => {
    const { hub, agent, events, starts, startedApps } = setup({ sdk: "28\n", running: false });
    const room = await hub.openRoom(agent, undefined, "com.example.app");
    expect(room).toMatchObject({
      id: "room-1",
      serial: "SERIAL1",
      app: "com.example.app",
      display: "main",
      fallback: true,
    });
    expect(room.message).toContain("Android 10 or later");
    expect(room.message).toContain("main screen");
    // No virtual display session; the main screen opens and the app starts on it.
    expect(starts).toEqual([{ serial: "SERIAL1", display: "main", options: undefined }]);
    expect(startedApps).toEqual([{ serial: "SERIAL1", display: "main", name: "com.example.app" }]);
    expect(events.some((event) => event.kind === "openScreen" && event.display === "main")).toBe(true);
    expect(events.some((event) => event.kind === "rooms" && event.rooms[0]?.fallback === true)).toBe(true);
  });

  it("falls back to the main screen when the virtual display session fails", async () => {
    const { hub, agent, events, stopped, startedApps } = setup({ failDisplays: ["room-1"] });
    const room = await hub.openRoom(agent, undefined, "com.example.app");
    expect(room).toMatchObject({ id: "room-1", display: "main", fallback: true });
    expect(room.message).toContain("Virtual displays aren't supported here");
    expect(stopped).toContainEqual({ serial: "SERIAL1", display: "room-1" });
    expect(events.some((event) => event.kind === "closeScreen" && event.display === "room-1")).toBe(true);
    expect(startedApps).toEqual([{ serial: "SERIAL1", display: "main", name: "com.example.app" }]);
    expect(hub.listRooms()).toEqual([room]);
  });

  it("needs control permission before opening a room", async () => {
    const { hub, agent, starts } = setup({ allow: false });
    await expect(hub.openRoom(agent, undefined, "com.example.app")).rejects.toThrow(/did not allow claude-code to control Pixel 8/);
    expect(starts).toEqual([]);
    expect(hub.listRooms()).toEqual([]);
  });
});
