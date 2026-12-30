import { describe, expect, it, vi } from "vitest";
import type { AgentsEvent } from "../../shared/agents.js";
import type { ScreenInput } from "../../shared/screen.js";
import type { AdbRunner } from "../adb.js";
import type { ScreenStartOptions } from "../screens.js";
import { AgentHub, type ScreenControl } from "./hub.js";
import { createSession } from "./identity.js";

const DEVICES = "List of devices attached\nSERIAL1  device model:Pixel_8\n";
const AWAKE = "Power Manager State:\n  mWakefulness=Awake\n";
const ASLEEP = "Power Manager State:\n  mWakefulness=Asleep\n";
const DISPLAY_DUMP = `
DISPLAY MANAGER (dumpsys display)
  Display 0:
    mDisplayId=0
    mBaseDisplayInfo=DisplayInfo{"Built-in Screen", displayId 0, real 1080 x 2400, density 420}
  Display 1:
    mDisplayId=1
    mBaseDisplayInfo=DisplayInfo{"HDMI Screen", displayId 1, real 1920 x 1080, density 213}
`;

function setup(
  options: {
    allow?: boolean;
    power?: string;
    pins?: ReadonlyMap<string, string>;
    displays?: string;
  } = {},
) {
  const events: AgentsEvent[] = [];
  const inputs: Array<{ readonly serial: string; readonly display: string; readonly input: ScreenInput }> = [];
  const starts: Array<{ readonly serial: string; readonly display: string; readonly options: ScreenStartOptions | undefined }> = [];
  const stopped: Array<{ readonly serial: string; readonly display: string }> = [];
  const wakes: string[] = [];
  const sleeps: number[] = [];
  const log: string[] = [];
  const running = new Set<string>(["main"]);
  const optionsByDisplay = new Map<string, ScreenStartOptions>();
  let power = options.power ?? AWAKE;
  let time = Date.parse("2026-12-22T00:00:00Z");

  const runAdb = vi.fn<AdbRunner>(async (args) => {
    if (args[0] === "devices") return Buffer.from(DEVICES);
    if (args.includes("getprop")) return Buffer.from("33\n");
    if (args.includes("power")) return Buffer.from(power);
    if (args.includes("display")) return Buffer.from(options.displays ?? DISPLAY_DUMP);
    if (args.includes("window")) {
      const typedPin = inputs.some((entry) => entry.input.kind === "hidText");
      return Buffer.from(typedPin ? "  isKeyguardShowing=false\n" : "  isKeyguardShowing=true\n");
    }
    return Buffer.from("");
  });

  const screens: ScreenControl = {
    isRunning: (_serial, display = "main") => running.has(display),
    size: (_serial, display = "main") => (running.has(display) ? { width: 1080, height: 2400 } : undefined),
    waitRunning: async (_serial, _timeoutMs, display = "main") => {
      running.add(display);
    },
    input: (serial, input, display = "main") => inputs.push({ serial, display, input }),
    startApp: () => undefined,
    wake: (serial) => wakes.push(serial),
    pasteText: () => undefined,
    start: (serial, display = "main", startOptions) => {
      starts.push({ serial, display, options: startOptions });
      running.add(display);
      if (startOptions !== undefined) optionsByDisplay.set(display, startOptions);
    },
    stop: (serial, display = "main") => {
      stopped.push({ serial, display });
      running.delete(display);
    },
    isKeepingScreenOff: (_serial, display = "main") => optionsByDisplay.get(display)?.keepScreenOff === true,
    active: (_serial) =>
      [...running].map((display) => {
        const saved = optionsByDisplay.get(display);
        return {
          serial: "SERIAL1",
          display,
          running: true,
          ...(saved?.app === undefined ? {} : { app: saved.app }),
          ...(saved?.virtualDisplay === undefined ? {} : { virtualDisplay: saved.virtualDisplay }),
          ...(saved?.keepScreenOff === undefined ? {} : { keepScreenOff: saved.keepScreenOff }),
        };
      }),
  };

  const pinMap = options.pins ?? new Map<string, string>();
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
    now: () => new Date(time),
    pins: {
      has: (serial) => pinMap.has(serial),
      get: (serial) => pinMap.get(serial),
    },
  });
  const agent = hub.openSession(createSession("session-1"), "claude-code");
  return {
    hub,
    agent,
    events,
    inputs,
    starts,
    stopped,
    wakes,
    sleeps,
    log,
    runAdb,
    setPower: (value: string) => {
      power = value;
    },
    advance: (ms: number) => {
      time += ms;
    },
  };
}

describe("displays and virtual displays through the hub", () => {
  it("lists physical displays and open screens with first-class screen ids", async () => {
    const { hub, agent, events, starts } = setup();
    const started = await hub.startVirtualDisplay(agent, "SERIAL1", {
      width: 720,
      height: 1280,
      dpi: 240,
    });
    expect(started.screen).toMatchObject({
      id: { serial: "SERIAL1", display: "virtual-1" },
      serial: "SERIAL1",
      display: "virtual-1",
      kind: "virtual",
      label: "Virtual display 1",
      width: 720,
      height: 1280,
      dpi: 240,
      keepScreenOff: false,
    });
    expect(starts).toContainEqual({
      serial: "SERIAL1",
      display: "virtual-1",
      options: { virtualDisplay: { width: 720, height: 1280, dpi: 240 } },
    });
    expect(events.some((event) => event.kind === "openScreen" && event.screen?.display === "virtual-1")).toBe(true);
    expect(events.some((event) => event.kind === "action" && event.action.display === "virtual-1")).toBe(false);
    expect(events.some((event) => event.kind === "permission" && event.prompt.capability === "control")).toBe(true);
    const activity = events.find((event) => event.kind === "activity");
    expect(activity?.kind === "activity" ? activity.entry : undefined).toMatchObject({
      tool: "start_virtual_display",
      summary: "started virtual display virtual-1",
      ok: true,
    });

    const listed = await hub.listDisplays(agent, "SERIAL1");
    expect(listed.device.serial).toBe("SERIAL1");
    expect(listed.displays).toEqual([
      { id: 0, name: "Built-in Screen", width: 1080, height: 2400, dpi: 420 },
      { id: 1, name: "HDMI Screen", width: 1920, height: 1080, dpi: 213 },
    ]);
    expect(listed.screens.map((screen) => [screen.serial, screen.display, screen.kind, screen.running])).toEqual([
      ["SERIAL1", "main", "main", true],
      ["SERIAL1", "display-1", "physical", false],
      ["SERIAL1", "virtual-1", "virtual", true],
    ]);
    expect(listed.screens[1]?.id).toEqual({ serial: "SERIAL1", display: "display-1" });
    expect(listed.screens[2]?.id).toEqual({ serial: "SERIAL1", display: "virtual-1" });

    const stopped = await hub.stopScreen(agent, "SERIAL1", "virtual-1");
    expect(stopped).toEqual({ ok: true });
    expect(events.some((event) => event.kind === "activity" && event.entry.tool === "list_displays" && event.entry.summary === "listed displays")).toBe(true);
  });

  it("starts a second virtual display as another screen and closes only that one", async () => {
    const { hub, agent, starts, stopped } = setup();
    const first = await hub.startVirtualDisplay(agent, "SERIAL1", { app: "com.example.app" });
    const second = await hub.startVirtualDisplay(agent, "SERIAL1", { keepScreenOff: true });
    expect(first.screen.display).toBe("virtual-1");
    expect(second.screen.display).toBe("virtual-2");
    expect(second.screen.keepScreenOff).toBe(true);
    expect(starts.map((entry) => [entry.display, entry.options?.app, entry.options?.keepScreenOff])).toEqual([
      ["virtual-1", "com.example.app", undefined],
      ["virtual-2", undefined, true],
    ]);
    expect(stopped).toEqual([]);
    const listed = await hub.listDisplays(agent, "SERIAL1");
    expect(listed.screens.filter((screen) => screen.kind === "virtual").map((screen) => screen.display)).toEqual([
      "virtual-1",
      "virtual-2",
    ]);
  });

  it("refuses virtual displays on Android older than 10 and when control permission is denied", async () => {
    const old = setup({ displays: DISPLAY_DUMP });
    old.runAdb.mockImplementation(async (args) => {
      if (args[0] === "devices") return Buffer.from(DEVICES);
      if (args.includes("getprop")) return Buffer.from("28\n");
      if (args.includes("power")) return Buffer.from(AWAKE);
      return Buffer.from("");
    });
    await expect(old.hub.startVirtualDisplay(old.agent, "SERIAL1", {})).rejects.toThrow(/Android 10 or later/);
    expect(old.starts).toEqual([]);

    const denied = setup({ allow: false });
    await expect(denied.hub.startVirtualDisplay(denied.agent, "SERIAL1", {})).rejects.toThrow(/did not allow/);
    expect(denied.starts).toEqual([]);
  });

  it("starts a user virtual display from IPC-style calls without a permission prompt", async () => {
    const { hub, starts, events } = setup();
    const started = await hub.startVirtualDisplayAsUser("SERIAL1", { width: 800, height: 600, dpi: 160 });
    expect(started.screen.display).toBe("virtual-1");
    expect(starts[0]?.options?.virtualDisplay).toEqual({ width: 800, height: 600, dpi: 160 });
    expect(events.some((event) => event.kind === "permission")).toBe(false);
    expect(events.some((event) => event.kind === "activity" && event.entry.actor === "you")).toBe(true);
  });

  it("wakes a sleeping phone through adb first, unless the screen should stay off", async () => {
    const asleep = setup({ power: ASLEEP });
    const wokeUp = () => asleep.runAdb.mock.calls.some((call) => call[0].join(" ").includes("keyevent 224"));
    await asleep.hub.startVirtualDisplayAsUser("SERIAL1", { keepScreenOff: true });
    expect(wokeUp()).toBe(false);
    await asleep.hub.startVirtualDisplayAsUser("SERIAL1");
    expect(wokeUp()).toBe(true);
  });
});

describe("connect without waking", () => {
  it("passes keep_screen_off to the screen session and does not wake before control actions", async () => {
    const { hub, agent, starts, wakes, setPower } = setup({ power: ASLEEP });
    await hub.startScreen(agent, "SERIAL1", undefined, { keepScreenOff: true });
    expect(starts).toEqual([{ serial: "SERIAL1", display: "main", options: { keepScreenOff: true } }]);

    await hub.tap(agent, undefined, { x: 100, y: 200 });
    expect(wakes).toEqual([]);
    // Even after the wake cache expires, a kept-off screen never gets a wake key.
    setPower(ASLEEP);
    await hub.tap(agent, undefined, { x: 120, y: 220 });
    expect(wakes).toEqual([]);

    // Another screen without the flag still wakes a sleeping phone.
    await hub.startScreen(agent, "SERIAL1", "display-1");
    await hub.tap(agent, "SERIAL1", { x: 100, y: 200 }, "display-1");
    expect(wakes).toEqual(["SERIAL1"]);
  });
});

describe("unlock with saved PIN", () => {
  it("wakes, opens the PIN page with space or a swipe, types the saved PIN, presses Enter and verifies the lock screen", async () => {
    const pins = new Map([["SERIAL1", "123456"]]);
    const { hub, agent, inputs, wakes, events, log, runAdb } = setup({ pins });
    const outcome = await hub.unlock(agent, "SERIAL1");
    expect(outcome).toMatchObject({
      device: { serial: "SERIAL1" },
      unlocked: true,
      message: "Unlocked with the saved PIN.",
    });
    expect(wakes).toEqual(["SERIAL1"]);
    expect(inputs[0]?.input).toEqual({ kind: "key", keycode: 62, ctrl: false });
    const swipes = inputs.filter((entry) => entry.input.kind === "touch");
    expect(swipes.length).toBeGreaterThanOrEqual(3);
    expect(swipes[0]?.input).toMatchObject({ kind: "touch", action: "down" });
    expect(swipes.at(-1)?.input).toMatchObject({ kind: "touch", action: "up" });
    const typed = inputs.filter((entry) => entry.input.kind === "hidText");
    expect(typed).toEqual([
      { serial: "SERIAL1", display: "main", input: { kind: "hidText", text: "123456" } },
    ]);
    const enter = inputs.filter((entry) => entry.input.kind === "hidKey");
    expect(enter).toEqual([{ serial: "SERIAL1", display: "main", input: { kind: "hidKey", key: "enter" } }]);
    expect(runAdb).toHaveBeenCalledWith(["-s", "SERIAL1", "shell", "dumpsys", "window"], { timeoutMs: 4000 });

    expect(events.some((event) => event.kind === "permission" && event.prompt.capability === "control")).toBe(true);
    const entry = JSON.parse(log[0] ?? "{}") as { tool?: string; summary?: string; ok?: boolean };
    expect(entry).toMatchObject({ tool: "unlock", summary: "Unlocked with saved PIN", ok: true });
    expect(log.join("")).not.toContain("123456");
    expect(JSON.stringify(events)).not.toContain("123456");
    expect(inputs.filter((sent) => sent.input.kind === "text")).toEqual([]);
  });

  it("types only once the PIN page is up, and does not swipe when space opened it", async () => {
    const fixture = setup({ pins: new Map([["SERIAL1", "2468"]]) });
    let looksAfterSpace = 0;
    fixture.runAdb.mockImplementation(async (args) => {
      if (args[0] === "devices") return Buffer.from(DEVICES);
      if (args.includes("power")) return Buffer.from(AWAKE);
      if (!args.includes("window")) return Buffer.from("");
      if (fixture.inputs.some((entry) => entry.input.kind === "hidText")) return Buffer.from("  isKeyguardShowing=false\n");
      if (fixture.inputs.some((entry) => entry.input.kind === "key")) looksAfterSpace += 1;
      return Buffer.from(
        `  Window #1: Window{a1 u0 NotificationShade}:\n    mAttrs={(0,0)(fillxfill) fl=${looksAfterSpace >= 3 ? "SECURE " : ""}HARDWARE_ACCELERATED}\n  mCurrentFocus=Window{a1 u0 NotificationShade}\n  isKeyguardShowing=true\n`,
      );
    });
    expect((await fixture.hub.unlock(fixture.agent, "SERIAL1")).unlocked).toBe(true);
    expect(looksAfterSpace).toBe(3);
    expect(fixture.inputs.map((entry) => entry.input.kind)).toEqual(["key", "hidText", "hidKey"]);
  });

  it("needs control permission, never prompts without a saved PIN and never logs the PIN on failure", async () => {
    const denied = setup({ allow: false, pins: new Map([["SERIAL1", "4321"]]) });
    await expect(denied.hub.unlock(denied.agent, "SERIAL1")).rejects.toThrow(/did not allow/);
    expect(denied.inputs).toEqual([]);
    expect(denied.wakes).toEqual([]);

    const missing = setup();
    await expect(missing.hub.unlock(missing.agent, "SERIAL1")).rejects.toThrow(/No saved PIN for Pixel 8/);
    expect(missing.events.some((event) => event.kind === "permission")).toBe(false);
    expect(missing.inputs).toEqual([]);
  });

  it("unlocks as the user with the saved PIN and logs the same plain summary", async () => {
    const { hub, events, log, wakes } = setup({ pins: new Map([["SERIAL1", "2468"]]) });
    const outcome = await hub.unlockAsUser("SERIAL1");
    expect(outcome).toMatchObject({ unlocked: true });
    expect(wakes).toEqual(["SERIAL1"]);
    expect(events.some((event) => event.kind === "activity" && event.entry.actor === "you" && event.entry.summary === "Unlocked with saved PIN")).toBe(true);
    expect(log.length).toBeGreaterThan(0);
    for (const line of log) {
      // The random id and the time can hold the same digits by chance.
      const { id: _id, time: _time, ...entry } = JSON.parse(line) as Record<string, unknown>;
      expect(JSON.stringify(entry)).not.toContain("2468");
    }
  });

  it("reports when the phone stays on the lock screen after Enter", async () => {
    const locked = setup({ pins: new Map([["SERIAL1", "9999"]]) });
    locked.runAdb.mockImplementation(async (args) => {
      if (args[0] === "devices") return Buffer.from(DEVICES);
      if (args.includes("power")) return Buffer.from(AWAKE);
      if (args.includes("window")) return Buffer.from("  mDreamingLockscreen=true\n");
      return Buffer.from("");
    });
    const outcome = await locked.hub.unlock(locked.agent, "SERIAL1");
    expect(outcome.unlocked).toBe(false);
    expect(outcome.message).toContain("still on the lock screen");
    expect(JSON.parse(locked.log[0] ?? "{}")).toMatchObject({
      tool: "unlock",
      summary: "Could not unlock with saved PIN",
      ok: false,
    });
  });
});
