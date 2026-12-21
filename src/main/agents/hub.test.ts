import { describe, expect, it, vi } from "vitest";
import type { AgentsEvent } from "../../shared/agents.js";
import type { ScreenInput } from "../../shared/screen.js";
import type { AdbRunner } from "../adb.js";
import { AgentHub, AsyncMutex, isAsleepFromPowerDump, parseWakefulness, summarize, type ScreenControl } from "./hub.js";
import { createSession } from "./identity.js";

const DEVICES = "List of devices attached\nSERIAL1  device model:Pixel_8\n";
const AWAKE = "Power Manager State:\n  mWakefulness=Awake\n  mIsPowered=true\n";
const ASLEEP = "Power Manager State:\n  mWakefulness=Asleep\n  mIsPowered=true\n";

function setup(
  options: {
    running?: boolean;
    devices?: string;
    allow?: boolean;
    tokenStored?: "encrypted" | "plain";
    adb?: (args: readonly string[]) => string | undefined;
    power?: string;
  } = {},
) {
  const events: AgentsEvent[] = [];
  const inputs: ScreenInput[] = [];
  const pasted: Array<{ serial: string; text: string }> = [];
  const wakes: string[] = [];
  const sleeps: number[] = [];
  let running = options.running ?? true;
  let power = options.power ?? AWAKE;
  let time = Date.parse("2026-01-01T00:00:00Z");
  const screens: ScreenControl = {
    isRunning: () => running,
    size: () => (running ? { width: 1080, height: 2400 } : undefined),
    waitRunning: async () => {
      running = true;
    },
    input: (_serial, input) => inputs.push(input),
    startApp: vi.fn<(serial: string, name: string) => void>(),
    wake: (serial) => wakes.push(serial),
    pasteText: (serial, value) => {
      pasted.push({ serial, text: value });
    },
  };
  const runAdb = vi.fn<AdbRunner>(async (args) => {
    if (args[0] === "devices") return Buffer.from(options.devices ?? DEVICES);
    if (args.includes("power")) {
      if (options.power !== undefined) return Buffer.from(power);
      if (options.adb) return Buffer.from(options.adb(args) ?? "");
      return Buffer.from(power);
    }
    return Buffer.from(options.adb?.(args) ?? "");
  });
  const log: string[] = [];
  const hub = new AgentHub({
    screens,
    runAdb,
    port: 47110,
    tokenStored: () => options.tokenStored ?? "plain",
    send: (event) => {
      events.push(event);
      // Answer permission prompts and screenshot requests like the window would.
      if (event.kind === "permission") hub.answerPermission(event.prompt.id, options.allow ?? true);
      if (event.kind === "capture") hub.captureResult({ id: event.id, ok: true, data: new Uint8Array([0xff, 0xd8]) });
    },
    appendLog: (line) => log.push(line),
    screenshotMaxSide: 1280,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    now: () => new Date(time),
  });
  const agent = hub.openSession(createSession("session-1"), "claude-code");
  const powerChecks = () => runAdb.mock.calls.filter((call) => call[0].includes("power")).length;
  return {
    hub,
    agent,
    events,
    inputs,
    log,
    screens,
    pasted,
    wakes,
    sleeps,
    runAdb,
    powerChecks,
    setPower: (value: string) => {
      power = value;
    },
    advanceTime: (ms: number) => {
      time += ms;
    },
  };
}

const ONE_BUTTON_DUMP = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0">
<node index="0" text="" resource-id="" class="android.widget.FrameLayout" package="com.example" content-desc="" clickable="false" enabled="true" focused="false" scrollable="false" bounds="[0,0][1080,2400]">
<node index="0" text="Sign in" resource-id="com.example:id/login" class="android.widget.Button" package="com.example" content-desc="" clickable="true" enabled="true" focused="false" scrollable="false" bounds="[100,1100][980,1300]" />
</node></hierarchy>UI hierchary dumped to: /dev/tty
`;

function dumpReply(args: readonly string[]): string | undefined {
  return args.includes("uiautomator") ? ONE_BUTTON_DUMP : undefined;
}

describe("AsyncMutex", () => {
  it("runs work one at a time in call order", async () => {
    const mutex = new AsyncMutex();
    const order: string[] = [];
    const first = mutex.run(async () => {
      order.push("first start");
      await Promise.resolve();
      order.push("first end");
      return 1;
    });
    const second = mutex.run(async () => {
      order.push("second start");
      order.push("second end");
      return 2;
    });
    await expect(Promise.all([first, second])).resolves.toEqual([1, 2]);
    expect(order).toEqual(["first start", "first end", "second start", "second end"]);
  });

  it("releases the lock when work throws", async () => {
    const mutex = new AsyncMutex();
    const failed = mutex.run(async () => {
      throw new Error("boom");
    });
    const next = mutex.run(async () => "ok");
    await expect(failed).rejects.toThrow("boom");
    await expect(next).resolves.toBe("ok");
  });
});

describe("summarize", () => {
  it("describes actions without typed text", () => {
    expect(summarize("tap", { x: 1, y: 2 })).toBe("tapped at (1, 2)");
    expect(summarize("type_text", { text: "secret password" })).toBe("typed 15 characters");
    expect(summarize("type_text", { text: "a" })).toBe("typed 1 character");
    expect(summarize("key", { key: "back" })).toBe("pressed back");
    expect(summarize("clear_text", {})).toBe("cleared the focused field");
    expect(summarize("screen_state", {})).toBe("read the screen state");
    expect(summarize("tap_element", { index: 2 })).toBe("tapped element 2");
    expect(summarize("scroll", { direction: "down", amount: "page" })).toBe("scrolled down a page");
    expect(summarize("scroll", { direction: "up", amount: "small" })).toBe("scrolled up a little");
    expect(summarize("open_uri", { uri: "https://example.com" })).toBe("opened https://example.com");
    expect(summarize("open_settings", { page: "WIFI_SETTINGS" })).toBe("opened settings page WIFI_SETTINGS");
  });
});

describe("wakefulness", () => {
  it("reads mWakefulness from dumpsys power output", () => {
    expect(parseWakefulness(AWAKE)).toBe("Awake");
    expect(parseWakefulness(ASLEEP)).toBe("Asleep");
    expect(parseWakefulness("  mWakefulness=Dozing\r\n")).toBe("Dozing");
    expect(parseWakefulness("Power Manager State:\n  mIsPowered=true\n")).toBeUndefined();
    expect(parseWakefulness("")).toBeUndefined();
  });

  it("treats states other than Awake as asleep", () => {
    expect(isAsleepFromPowerDump(AWAKE)).toBe(false);
    expect(isAsleepFromPowerDump(ASLEEP)).toBe(true);
    expect(isAsleepFromPowerDump("mWakefulness=Dozing\n")).toBe(true);
    expect(isAsleepFromPowerDump("mWakefulness=Dreaming\n")).toBe(true);
    expect(isAsleepFromPowerDump("error: no devices/emulators found\n")).toBe(false);
  });
});

describe("AgentHub sessions", () => {
  it("names sessions from the client, suffixes duplicates and assigns slots", () => {
    const { hub, agent } = setup();
    expect(agent.nickname).toBe("claude-code");
    expect(agent.slot).toBe(1);
    const second = hub.openSession(createSession("session-2"), "Claude Code");
    expect(second.nickname).toBe("claude-code-2");
    expect(second.slot).toBe(2);
    const third = hub.openSession(createSession("session-3"), undefined);
    expect(third.nickname).toBe("agent");
    expect(third.slot).toBe(3);
    expect(hub.state().connected).toEqual([
      { nickname: "claude-code", slot: 1 },
      { nickname: "claude-code-2", slot: 2 },
      { nickname: "agent", slot: 3 },
    ]);
  });

  it("renames a session with a slug, appends -2 for a live duplicate and keeps slots stable", () => {
    const { hub, agent } = setup();
    const other = hub.openSession(createSession("session-2"), "other-agent");
    hub.setNickname(agent, "My Agent");
    expect(agent.nickname).toBe("my-agent");
    expect(agent.slot).toBe(1);
    hub.setNickname(other, "My Agent");
    expect(other.nickname).toBe("my-agent-2");
    expect(hub.state().connected).toEqual([
      { nickname: "my-agent", slot: 1 },
      { nickname: "my-agent-2", slot: 2 },
    ]);
  });

  it("frees a nickname, a slot and permissions when a session closes", async () => {
    const { hub, agent, log } = setup();
    const other = hub.openSession(createSession("session-2"), "other-agent");
    hub.closeSession(other);
    expect(hub.state().connected).toEqual([{ nickname: "claude-code", slot: 1 }]);
    const next = hub.openSession(createSession("session-3"), "other-agent");
    expect(next.nickname).toBe("other-agent");
    expect(next.slot).toBe(2);
    await hub.tap(agent, undefined, { x: 10, y: 10 });
    expect(hub.state().tokenStored).toBe("plain");
    expect(log).toHaveLength(1);
  });

  it("uses the new nickname in activity, cursors and permission prompts", async () => {
    const { hub, agent, events, log } = setup();
    hub.setNickname(agent, "navigator");
    await hub.tap(agent, undefined, { x: 288, y: 640 });
    expect(events.some((e) => e.kind === "permission" && e.prompt.agentName === "navigator")).toBe(true);
    expect(events.some((e) => e.kind === "action" && e.action.agentName === "navigator")).toBe(true);
    expect(JSON.parse(log[0] ?? "{}")).toMatchObject({ agentName: "navigator" });
  });

  it("reports how the token is stored", () => {
    const { hub } = setup({ tokenStored: "encrypted" });
    expect(hub.state().tokenStored).toBe("encrypted");
  });
});

describe("AgentHub", () => {
  it("maps a tap from screenshot to video pixels, draws the cursor and logs it", async () => {
    const { hub, agent, events, inputs, log } = setup();
    await hub.tap(agent, undefined, { x: 288, y: 640 });
    expect(inputs).toEqual([
      { kind: "touch", action: "down", x: 540, y: 1200, pointerId: 1 },
      { kind: "touch", action: "up", x: 540, y: 1200, pointerId: 1 },
    ]);
    expect(events.some((e) => e.kind === "permission" && e.prompt.capability === "control")).toBe(true);
    expect(events.some((e) => e.kind === "action" && e.action.kind === "tap")).toBe(true);
    expect(log).toHaveLength(1);
    expect(JSON.parse(log[0] ?? "{}")).toMatchObject({ agentName: "claude-code", summary: "tapped at (288, 640)", ok: true });
  });

  it("injects plain ASCII text", async () => {
    const { hub, agent, inputs, pasted } = setup();
    await hub.typeText(agent, undefined, "hello 123");
    expect(inputs).toEqual([{ kind: "text", text: "hello 123" }]);
    expect(pasted).toEqual([]);
  });

  it("pastes text with emoji or non-ASCII characters through the clipboard", async () => {
    const { hub, agent, inputs, pasted } = setup();
    await hub.typeText(agent, undefined, "héllo 😀");
    expect(pasted).toEqual([{ serial: "SERIAL1", text: "héllo 😀" }]);
    expect(inputs).toEqual([]);
  });

  it("clears the focused field with Ctrl+A then delete", async () => {
    const { hub, agent, inputs, log } = setup();
    await hub.clearText(agent, undefined);
    expect(inputs).toEqual([
      { kind: "key", keycode: 29, ctrl: true },
      { kind: "key", keycode: 67, ctrl: false },
    ]);
    expect(JSON.parse(log[0] ?? "{}")).toMatchObject({ summary: "cleared the focused field", ok: true });
  });

  it("never logs typed text", async () => {
    const { hub, agent, log, events } = setup();
    await hub.typeText(agent, undefined, "hunter2");
    await hub.typeText(agent, undefined, "héllo 😀");
    const visible = JSON.stringify(events.filter((e) => e.kind !== "permission"));
    expect(log.join("")).not.toContain("hunter2");
    expect(log.join("")).not.toContain("héllo 😀");
    expect(visible).not.toContain("hunter2");
    expect(visible).not.toContain("héllo 😀");
  });

  it("refuses everything while paused", async () => {
    const { hub, agent, inputs } = setup();
    hub.setPaused(true);
    await expect(hub.tap(agent, undefined, { x: 1, y: 1 })).rejects.toThrow(/paused/);
    expect(inputs).toEqual([]);
  });

  it("refuses when the user denies", async () => {
    const { hub, agent, inputs } = setup({ allow: false });
    await expect(hub.tap(agent, undefined, { x: 1, y: 1 })).rejects.toThrow(/did not allow claude-code to control Pixel 8/);
    expect(inputs).toEqual([]);
  });

  it("rejects points outside the screenshot", async () => {
    const { hub, agent } = setup();
    await expect(hub.tap(agent, undefined, { x: 576, y: 10 })).rejects.toThrow(/outside the screen, which is 576x1280/);
  });

  it("opens the screen in the window before a screenshot", async () => {
    const { hub, agent, events } = setup({ running: false });
    const shot = await hub.screenshot(agent, undefined);
    expect(events.some((e) => e.kind === "openScreen" && e.serial === "SERIAL1")).toBe(true);
    expect(shot.size).toEqual({ width: 576, height: 1280 });
    expect(shot.jpeg).toEqual(new Uint8Array([0xff, 0xd8]));
  });

  it("warns in a screenshot when the focused window blocks screenshots", async () => {
    const secureWindow = `WINDOW MANAGER WINDOWS (dumpsys window windows)
  Window #0: Window{abc123 u0 com.example.bank/com.example.bank.MainActivity}:
    mAttrs={(0,0)(fillxfill) ty=BASE_APPLICATION
      fl=LAYOUT_IN_SCREEN SECURE HARDWARE_ACCELERATED}
    mHasSurface=true
  mCurrentFocus=Window{abc123 u0 com.example.bank/com.example.bank.MainActivity}
  mFocusedApp=ActivityRecord{def456 u0 com.example.bank/.MainActivity t42}
`;
    const { hub, agent, log } = setup({ adb: (args) => (args[4] === "window" ? secureWindow : "") });
    const shot = await hub.screenshot(agent, undefined);
    expect(shot.warning).toBe("The app blocks screenshots, so the image is black. Use ui_tree to read the screen instead.");
    expect(JSON.parse(log[0] ?? "{}")).toMatchObject({ summary: "took a screenshot", ok: true });
  });

  it("leaves out the screenshot warning when the window is not secure or the check fails", async () => {
    const insecureWindow = `WINDOW MANAGER WINDOWS (dumpsys window windows)
  Window #0: Window{abc123 u0 com.example.app/com.example.app.MainActivity}:
    mAttrs={(0,0)(fillxfill) ty=BASE_APPLICATION
      fl=LAYOUT_IN_SCREEN HARDWARE_ACCELERATED}
  mCurrentFocus=Window{abc123 u0 com.example.app/com.example.app.MainActivity}
`;
    const insecure = setup({ adb: (args) => (args[4] === "window" ? insecureWindow : "") });
    const shot = await insecure.hub.screenshot(insecure.agent, undefined);
    expect(shot.warning).toBeUndefined();
    expect("warning" in shot).toBe(false);

    const failing = setup({
      adb: () => {
        throw new Error("dumpsys failed");
      },
    });
    const failedShot = await failing.hub.screenshot(failing.agent, undefined);
    expect(failedShot.warning).toBeUndefined();
  });

  it("reports screen state from parallel dumpsys calls with view permission", async () => {
    const window = `WINDOW MANAGER WINDOWS (dumpsys window windows)
  Window #0: Window{abc123 u0 com.example.bank/com.example.bank.MainActivity}:
    mAttrs={(0,0)(fillxfill) ty=BASE_APPLICATION
      fl=LAYOUT_IN_SCREEN SECURE HARDWARE_ACCELERATED}
  mCurrentFocus=Window{abc123 u0 com.example.bank/com.example.bank.MainActivity}
  mFocusedApp=ActivityRecord{def456 u0 com.example.bank/.MainActivity t42}
  isKeyguardShowing=false
`;
    const outputs: Record<string, string> = {
      window,
      input_method: "INPUT METHOD MANAGER\n  mInputShown=true\n",
      power: "POWER MANAGER\n  mWakefulness=Awake\n",
      input: "INPUT MANAGER STATE\n  SurfaceOrientation: 1\n",
    };
    const { hub, agent, events, runAdb } = setup({ adb: (args) => outputs[args[4] ?? ""] ?? "" });
    const state = await hub.screenState(agent, undefined);
    expect(state).toEqual({
      app: "com.example.bank",
      activity: "com.example.bank.MainActivity",
      keyboardShown: true,
      wakefulness: "Awake",
      locked: false,
      orientation: "landscape",
      secure: true,
    });
    expect(events.some((e) => e.kind === "permission" && e.prompt.capability === "view")).toBe(true);
    for (const service of ["window", "input_method", "power", "input"]) {
      expect(runAdb).toHaveBeenCalledWith(["-s", "SERIAL1", "shell", "dumpsys", service], { timeoutMs: 4000 });
    }
  });

  it("returns what it can when a screen state dumpsys call fails", async () => {
    const { hub, agent } = setup({
      adb: (args) => {
        const service = args[4];
        if (service === "power") throw new Error("dumpsys failed");
        if (service === "input_method") return "  mInputShown=false\n";
        return "";
      },
    });
    const state = await hub.screenState(agent, undefined);
    expect(state).toEqual({
      app: undefined,
      activity: undefined,
      keyboardShown: false,
      wakefulness: undefined,
      locked: undefined,
      orientation: undefined,
      secure: undefined,
    });
  });

  it("asks for a serial when several devices are ready", async () => {
    const { hub, agent } = setup({ devices: `${DEVICES}SERIAL2  device model:Pixel_9\n` });
    await expect(hub.tap(agent, undefined, { x: 1, y: 1 })).rejects.toThrow(/Several devices.*Pass a serial/);
  });

  it("swipes along a path from down to up", async () => {
    const { hub, agent, inputs } = setup();
    await hub.swipe(agent, undefined, { x: 0, y: 1000 }, { x: 0, y: 200 }, 64);
    expect(inputs[0]).toMatchObject({ action: "down" });
    expect(inputs.at(-1)).toMatchObject({ action: "up" });
    expect(inputs.slice(1, -1).every((i) => i.kind === "touch" && i.action === "move")).toBe(true);
  });

  it("wakes a sleeping device before every control action", async () => {
    const { hub, agent, wakes } = setup({ power: ASLEEP });
    await hub.tap(agent, undefined, { x: 10, y: 10 });
    await hub.key(agent, undefined, "back");
    expect(wakes).toEqual(["SERIAL1", "SERIAL1"]);
  });

  it("does not wake an awake device for control actions and caches the check", async () => {
    const { hub, agent, wakes, powerChecks, advanceTime } = setup();
    await hub.tap(agent, undefined, { x: 10, y: 10 });
    advanceTime(1_500);
    await hub.tap(agent, undefined, { x: 10, y: 10 });
    expect(wakes).toEqual([]);
    expect(powerChecks()).toBe(1);
  });

  it("caches a sleeping check for two seconds", async () => {
    const { hub, agent, wakes, powerChecks, advanceTime, setPower } = setup({ power: ASLEEP });
    await hub.tap(agent, undefined, { x: 10, y: 10 });
    advanceTime(1_000);
    await hub.tap(agent, undefined, { x: 10, y: 10 });
    expect(powerChecks()).toBe(1);
    expect(wakes).toEqual(["SERIAL1", "SERIAL1"]);

    setPower(AWAKE);
    advanceTime(1_001);
    await hub.tap(agent, undefined, { x: 10, y: 10 });
    expect(powerChecks()).toBe(2);
    expect(wakes).toEqual(["SERIAL1", "SERIAL1"]);
  });

  it("wakes a sleeping device when the screen is just opened", async () => {
    const { hub, agent, wakes } = setup({ running: false, power: ASLEEP });
    await hub.screenshot(agent, undefined);
    expect(wakes).toEqual(["SERIAL1"]);
  });

  it("does not wake for view tools on an awake device", async () => {
    const running = setup();
    await running.hub.screenshot(running.agent, undefined);
    expect(running.wakes).toEqual([]);

    const opened = setup({ running: false });
    await opened.hub.screenshot(opened.agent, undefined);
    expect(opened.wakes).toEqual([]);
  });

  it("wakes a sleeping device before the new control tools too", async () => {
    const { hub, agent, wakes } = setup({ power: ASLEEP, adb: dumpReply });
    await hub.uiTree(agent, undefined);
    await hub.tapElement(agent, undefined, 1);
    await hub.scroll(agent, undefined, "down", "small");
    await hub.openUri(agent, undefined, "https://example.com");
    await hub.openSettings(agent, undefined, "WIFI_SETTINGS");
    expect(wakes).toEqual(["SERIAL1", "SERIAL1", "SERIAL1", "SERIAL1"]);
  });

  it("taps the centre of an element from the latest ui_tree", async () => {
    const { hub, agent, inputs, events, log } = setup({ adb: dumpReply });
    await expect(hub.tapElement(agent, undefined, 1)).rejects.toThrow(/Call ui_tree first/);
    const tree = await hub.uiTree(agent, undefined);
    expect(tree.text).toContain('1. Button "Sign in"');
    inputs.length = 0;
    log.length = 0;
    await hub.tapElement(agent, undefined, 1);
    expect(inputs).toEqual([
      { kind: "touch", action: "down", x: 540, y: 1200, pointerId: 1 },
      { kind: "touch", action: "up", x: 540, y: 1200, pointerId: 1 },
    ]);
    expect(events.some((e) => e.kind === "action" && e.action.kind === "tap" && e.action.points[0]?.x === 540)).toBe(true);
    expect(JSON.parse(log[0] ?? "{}")).toMatchObject({ tool: "tap_element", summary: "tapped element 1", ok: true });
  });

  it("rejects an element number outside the latest ui_tree and keeps lists per agent", async () => {
    const { hub, agent } = setup({ adb: dumpReply });
    await hub.uiTree(agent, undefined);
    await expect(hub.tapElement(agent, undefined, 2)).rejects.toThrow(/Call ui_tree again/);
    const other = hub.openSession(createSession("session-2"), "other-agent");
    await expect(hub.tapElement(other, undefined, 1)).rejects.toThrow(/Call ui_tree first/);
    hub.setNickname(agent, "navigator");
    await hub.tapElement(agent, undefined, 1);
  });

  it("scrolls the screen in the opposite finger direction", async () => {
    const { hub, agent, inputs, log } = setup();
    await hub.scroll(agent, undefined, "down", "page");
    expect(inputs[0]).toMatchObject({ kind: "touch", action: "down", x: 540, y: 1200 });
    expect(inputs.at(-1)).toMatchObject({ kind: "touch", action: "up", x: 540, y: 0 });
    expect(JSON.parse(log[0] ?? "{}")).toMatchObject({ summary: "scrolled down a page", ok: true });
  });

  it("scrolls from a given point with a small gesture", async () => {
    const { hub, agent, inputs, log, sleeps } = setup();
    await hub.scroll(agent, undefined, "up", "small", { x: 100, y: 300 });
    expect(inputs[0]).toMatchObject({ kind: "touch", action: "down" });
    expect(inputs.at(-1)).toMatchObject({ kind: "touch", action: "up" });
    const down = inputs[0];
    const up = inputs.at(-1);
    expect(down?.kind === "touch" && up?.kind === "touch" && up.y > down.y).toBe(true);
    expect(sleeps.at(-1)).toBeGreaterThan(0);
    expect(JSON.parse(log[0] ?? "{}")).toMatchObject({ tool: "scroll", summary: "scrolled up a little", ok: true });
  });

  it("waits 400 ms and reads a fresh ui_tree after an action", async () => {
    let xml = ONE_BUTTON_DUMP;
    const { hub, agent, sleeps } = setup({ adb: (args) => (args.includes("uiautomator") ? xml : undefined) });
    await hub.uiTree(agent, undefined);
    xml = ONE_BUTTON_DUMP.replace(
      "</node></hierarchy>",
      '<node index="1" text="Help" resource-id="" class="android.widget.Button" package="com.example" content-desc="" clickable="true" enabled="true" focused="false" scrollable="false" bounds="[100,1500][980,1700]" /></node></hierarchy>',
    );
    const device = await hub.tap(agent, undefined, { x: 288, y: 640 });
    sleeps.length = 0;
    const text = await hub.settleUiTree(agent, device);
    expect(sleeps).toEqual([400]);
    expect(text).toContain('2. Button "Help"');
    await hub.tapElement(agent, undefined, 2);
  });

  it("opens a URI with the VIEW intent and logs only the URI", async () => {
    const { hub, agent, runAdb, log, events } = setup();
    await hub.openUri(agent, undefined, "https://example.com/path?a=1#top");
    expect(runAdb).toHaveBeenCalledWith([
      "-s",
      "SERIAL1",
      "shell",
      "am",
      "start",
      "-a",
      "android.intent.action.VIEW",
      "-d",
      "https://example.com/path?a=1#top",
    ]);
    expect(JSON.parse(log[0] ?? "{}")).toMatchObject({
      tool: "open_uri",
      summary: "opened https://example.com/path?a=1#top",
      ok: true,
    });
    expect(events.some((e) => e.kind === "permission" && e.prompt.capability === "control")).toBe(true);
    expect(events.some((e) => e.kind === "action" && e.action.kind === "launch")).toBe(true);
  });

  it("rejects an invalid URI before running adb", async () => {
    const { hub, agent, runAdb } = setup();
    await expect(hub.openUri(agent, undefined, "https://example.com/a b")).rejects.toThrow(/valid URI/);
    await expect(hub.openUri(agent, undefined, "javascript:\"alert(1)\"")).rejects.toThrow(/valid URI/);
    expect(runAdb).not.toHaveBeenCalledWith(expect.arrayContaining(["am", "start"]));
  });

  it("opens a settings page and logs the page", async () => {
    const { hub, agent, runAdb, log } = setup();
    await hub.openSettings(agent, undefined, "WIFI_SETTINGS");
    expect(runAdb).toHaveBeenCalledWith(["-s", "SERIAL1", "shell", "am", "start", "-a", "android.settings.WIFI_SETTINGS"]);
    expect(JSON.parse(log[0] ?? "{}")).toMatchObject({
      tool: "open_settings",
      summary: "opened settings page WIFI_SETTINGS",
      ok: true,
    });
  });

  it("serializes concurrent taps on one device and gives each agent its slot as pointer id", async () => {
    const { hub, agent, inputs } = setup();
    const other = hub.openSession(createSession("session-2"), "other-agent");
    await Promise.all([
      hub.tap(agent, undefined, { x: 100, y: 100 }),
      hub.tap(other, undefined, { x: 200, y: 200 }),
    ]);
    expect(inputs).toHaveLength(4);
    const touches = inputs.filter((input) => input.kind === "touch");
    expect(touches).toHaveLength(4);
    // Each tap goes down and back up before the next one starts.
    const [firstDown, firstUp, secondDown, secondUp] = touches;
    expect(firstDown).toMatchObject({ action: "down" });
    expect(firstUp).toMatchObject({ action: "up" });
    expect(secondDown).toMatchObject({ action: "down" });
    expect(secondUp).toMatchObject({ action: "up" });
    expect(firstDown).toMatchObject({ x: firstUp?.x, y: firstUp?.y, pointerId: firstUp?.pointerId });
    expect(secondDown).toMatchObject({ x: secondUp?.x, y: secondUp?.y, pointerId: secondUp?.pointerId });
    expect(new Set(touches.map((touch) => touch.pointerId))).toEqual(new Set([1, 2]));
  });

  it("asks permission before an agent can use a phone camera or microphone", async () => {
    const { hub, agent, events } = setup();
    const device = await hub.requireCameraAccess(agent, undefined, "back_camera");
    expect(device.serial).toBe("SERIAL1");
    expect(events.some((event) => event.kind === "permission" && event.prompt.capability === "back_camera")).toBe(true);
    await expect(
      hub.requireCameraAccess(agent, undefined, "mic"),
    ).resolves.toMatchObject({ serial: "SERIAL1" });
    expect(events.some((event) => event.kind === "permission" && event.prompt.capability === "mic")).toBe(true);
  });

  it("refuses camera access when the user denies it", async () => {
    const { hub, agent } = setup({ allow: false });
    await expect(hub.requireCameraAccess(agent, undefined, "front_camera")).rejects.toThrow(/did not allow/);
  });
});
