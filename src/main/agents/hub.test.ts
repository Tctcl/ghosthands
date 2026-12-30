import { describe, expect, it, vi } from "vitest";
import type { AgentsEvent, PermissionAnswer } from "../../shared/agents.js";
import type { CameraModeInfo, CameraModeState, CameraSettings } from "../../shared/camera.js";
import { DEFAULT_PRO_SETTINGS, lensSchema, proSettingsSchema, type Lens } from "../../shared/pro-camera.js";
import type { ScreenInput } from "../../shared/screen.js";
import type { AdbRunner } from "../adb.js";
import { MacroTrail } from "../macros/trail.js";
import { AgentHub, AsyncMutex, isAsleepFromPowerDump, parseWakefulness, describeMoves, summarize, type CameraControl, type HubDeps, type ScreenControl } from "./hub.js";
import { createSession } from "./identity.js";
import { PermissionStore } from "./permission-store.js";

const DEVICES = "List of devices attached\nSERIAL1  device model:Pixel_8\n";
const AWAKE = "Power Manager State:\n  mWakefulness=Awake\n  mIsPowered=true\n";
const ASLEEP = "Power Manager State:\n  mWakefulness=Asleep\n  mIsPowered=true\n";

function setup(
  options: {
    running?: boolean;
    shown?: () => boolean;
    devices?: string;
    allow?: boolean;
    answer?: PermissionAnswer;
    tokenStored?: "encrypted" | "plain";
    adb?: (args: readonly string[]) => string | undefined;
    power?: string;
    permissionStore?: PermissionStore;
    apkStat?: (path: string) => { readonly isFile: boolean; readonly size: number } | undefined;
    clipboard?: string;
    camera?: CameraControl;
    reader?: HubDeps["reader"];
    advanceTimeOnSleep?: boolean;
    androidDisplayId?: (serial: string, display: string) => number | undefined;
  } = {},
) {
  const events: AgentsEvent[] = [];
  const inputs: ScreenInput[] = [];
  const pasted: Array<{ serial: string; text: string }> = [];
  const clips: Array<{ serial: string; text: string; display: string | undefined }> = [];
  const wakes: string[] = [];
  const sleeps: number[] = [];
  let running = options.running ?? true;
  let power = options.power ?? AWAKE;
  let clipboardText = options.clipboard ?? "phone clipboard";
  let devices = options.devices ?? DEVICES;
  let time = Date.parse("2026-01-01T00:00:00Z");
  const screens: ScreenControl = {
    isRunning: () => running,
    ...(options.shown === undefined ? {} : { isShown: options.shown }),
    ...(options.androidDisplayId === undefined ? {} : { androidDisplayId: options.androidDisplayId }),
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
    getClipboard: async () => clipboardText,
    setClipboard: (serial, text, display) => {
      clips.push({ serial, text, display });
      clipboardText = text;
    },
  };
  const runAdb = vi.fn<AdbRunner>(async (args) => {
    if (args[0] === "devices") return Buffer.from(devices);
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
      if (event.kind === "permission") {
        hub.answerPermission(event.prompt.id, options.answer ?? options.allow ?? true);
      }
      if (event.kind === "capture") hub.captureResult({ id: event.id, ok: true, data: new Uint8Array([0xff, 0xd8]) });
    },
    appendLog: (line) => log.push(line),
    screenshotMaxSide: 1280,
    sleep: async (ms) => {
      sleeps.push(ms);
      if (options.advanceTimeOnSleep === true) time += ms;
    },
    now: () => new Date(time),
    ...(options.permissionStore === undefined ? {} : { permissionStore: options.permissionStore }),
    ...(options.apkStat === undefined ? {} : { apkStat: options.apkStat }),
    ...(options.camera === undefined ? {} : { camera: options.camera }),
    ...(options.reader === undefined ? {} : { reader: options.reader }),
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
    clips,
    getClipboardText: () => clipboardText,
    wakes,
    sleeps,
    runAdb,
    powerChecks,
    setPower: (value: string) => {
      power = value;
    },
    setDevices: (value: string) => {
      devices = value;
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
    expect(describeMoves([{ do: "play Nf3" }, { do: "play e4 anyway" }], "org.lichess.mobileV2")).toBe("played Nf3, e4");
    // What is typed never gets into the list.
    expect(describeMoves([{ do: "press 1" }, { do: "press 2" }, { do: "write(my secret)" }], "com.example")).toBe('used "press" 2 times, "write" in com.example');
    expect(summarize("type_text", { text: "secret password" })).toBe("typed 15 characters");
    expect(summarize("type_text", { text: "a" })).toBe("typed 1 character");
    expect(summarize("key", { key: "back" })).toBe("pressed back");
    expect(summarize("clear_text", {})).toBe("cleared the focused field");
    expect(summarize("screen_state", {})).toBe("read the screen state");
    expect(summarize("tap_element", { index: 2 })).toBe("tapped element 2");
    expect(summarize("phone_act", { actions: 3 })).toBe("did 3 actions in one call");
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
    // Every window that shows the question has to hear that it is answered.
    const asked = events.flatMap((e) => (e.kind === "permission" ? [e.prompt.id] : []));
    expect(events.flatMap((e) => (e.kind === "permissionDone" ? [e.id] : []))).toEqual(asked);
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

  it("types plain ASCII multi-line text with Enter keys instead of the clipboard", async () => {
    const { hub, agent, inputs, pasted } = setup();
    await hub.typeText(agent, undefined, "first line\nsecond line\r\n\r\nfourth");
    expect(pasted).toEqual([]);
    expect(inputs).toEqual([
      { kind: "text", text: "first line" },
      { kind: "key", keycode: 66, ctrl: false },
      { kind: "text", text: "second line" },
      { kind: "key", keycode: 66, ctrl: false },
      { kind: "key", keycode: 66, ctrl: false },
      { kind: "text", text: "fourth" },
    ]);
  });

  it("still pastes multi-line text that contains non-ASCII characters", async () => {
    const { hub, agent, inputs, pasted } = setup();
    await hub.typeText(agent, undefined, "héllo\nworld");
    expect(pasted).toEqual([{ serial: "SERIAL1", text: "héllo\nworld" }]);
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

  it("lets an agent style its cursor, but not take another agent's colour", () => {
    const { hub } = setup();
    const ada = hub.openSession(createSession("ada"), "ada");
    const bob = hub.openSession(createSession("bob"), "bob");
    expect(hub.setCursor(ada, { color: "violet", hat: "crown" })).toEqual({ color: "violet", hat: "crown", face: "normal" });
    expect(hub.setCursor(ada, { face: "happy" })).toEqual({ color: "violet", hat: "crown", face: "happy" });
    expect(() => hub.setCursor(bob, { color: "violet" })).toThrow(/Another agent uses violet. Free colours: /);
    expect(hub.state().connected.find((agent) => agent.nickname === "ada")).toMatchObject({ slot: 5, look: { hat: "crown", face: "happy" } });
  });

  it("keeps the colour the user gave a named token", () => {
    const { hub } = setup();
    const named = hub.openSession(createSession("n", { kind: "named", id: "t1", name: "navigator", slot: 2 }));
    expect(() => hub.setCursor(named, { color: "lime" })).toThrow(/colour is set in Ghosthands/);
    expect(hub.setCursor(named, { hat: "bow" })).toEqual({ color: "amber", hat: "bow", face: "normal" });
  });

  it("does nothing on a screen the window doesn't show", async () => {
    const { hub, agent, inputs, events } = setup({ shown: () => false });
    await expect(hub.tap(agent, undefined, { x: 1, y: 1 })).rejects.toThrow(/isn't shown in the Ghosthands window/);
    expect(events.some((e) => e.kind === "openScreen")).toBe(true);
    expect(inputs).toEqual([]);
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

  it("opens the screen before anything that types, presses a key or opens something", async () => {
    const acts: ReadonlyArray<(hub: AgentHub, agent: ReturnType<typeof setup>["agent"]) => Promise<unknown>> = [
      (hub, agent) => hub.launchApp(agent, undefined, "com.example.app"),
      (hub, agent) => hub.key(agent, undefined, "home"),
      (hub, agent) => hub.typeText(agent, undefined, "hello"),
      (hub, agent) => hub.clearText(agent, undefined),
      (hub, agent) => hub.openUri(agent, undefined, "https://example.com"),
      (hub, agent) => hub.openSettings(agent, undefined, "WIFI_SETTINGS"),
    ];
    for (const act of acts) {
      const { hub, agent, events } = setup({ running: false });
      await act(hub, agent);
      expect(events.some((e) => e.kind === "openScreen" && e.serial === "SERIAL1")).toBe(true);
    }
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

  it("never types on the phone without a serial right after a browser or program", async () => {
    const { hub, agent } = setup();
    hub.noteBrowser(agent, "browser-1", "Type 5 characters", true);
    await expect(hub.typeText(agent, undefined, "hello")).rejects.toThrow(/Nothing was sent.*browser-1 last.*pass serial SERIAL1.*browser_act/);
    hub.noteDesktop(agent, "app-1", "Click", true);
    await expect(hub.tap(agent, undefined, { x: 1, y: 1 })).rejects.toThrow(/app-1 last.*desktop_act/);
    await hub.tap(agent, "SERIAL1", { x: 1, y: 1 });
    await expect(hub.tap(agent, undefined, { x: 1, y: 1 })).resolves.toBeDefined();
  });

  it("keeps the website or program in each activity entry it was made on", () => {
    const { hub, agent, events } = setup();
    hub.noteBrowser(agent, "browser-1", "goto https://bing.com/search", true, "bing.com");
    hub.noteDesktop(agent, "app-1", "Click button Save", true, "notepad");
    const entries = events.filter((event) => event.kind === "activity").map((event) => event.entry);
    expect(entries).toMatchObject([
      { serial: "browser-1", deviceName: "bing.com" },
      { deviceName: "notepad", tool: "desktop_act" },
    ]);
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
    expect(tree.text).toContain('1 "Sign in"');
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

  it("taps nothing when the screen changed since the agent's list, and shows the new one", async () => {
    let xml = ONE_BUTTON_DUMP;
    const { hub, agent, inputs } = setup({ adb: (args) => (args.includes("uiautomator") ? xml : undefined) });
    await hub.uiTree(agent, undefined);
    xml = ONE_BUTTON_DUMP.replace('text="Sign in"', 'text="Delete account"');
    await expect(hub.tapElement(agent, undefined, 1)).rejects.toThrow(/nothing was tapped[^]*1 "Delete account"/);
    expect(inputs).toEqual([]);
    // The agent has seen the new list now, so its numbers count.
    await hub.tapElement(agent, undefined, 1);
    expect(inputs).toHaveLength(2);
  });

  it("keeps the agent's numbers when it taps by name in between", async () => {
    let xml = ONE_BUTTON_DUMP;
    const { hub, agent, inputs } = setup({ adb: (args) => (args.includes("uiautomator") ? xml : undefined) });
    await hub.uiTree(agent, undefined);
    xml = ONE_BUTTON_DUMP.replace(
      '<node index="0" text="Sign in"',
      '<node index="1" text="Help" resource-id="" class="android.widget.Button" package="com.example" content-desc="" clickable="true" enabled="true" focused="false" scrollable="false" bounds="[100,100][980,300]" /><node index="0" text="Sign in"',
    );
    await hub.tapElementBySelector(agent, undefined, { text: "Help" });
    inputs.length = 0;
    await hub.tapElement(agent, undefined, 1);
    expect(inputs[0]).toMatchObject({ action: "down", y: 1200 });
  });

  it("says the result is unknown when the connection drops during a tap", async () => {
    const { hub, agent, screens, log } = setup();
    screens.input = () => {
      screens.isRunning = () => false;
    };
    await expect(hub.tap(agent, undefined, { x: 10, y: 10 })).rejects.toThrow(/may or may not have worked/);
    expect(JSON.parse(log.at(-1) ?? "{}")).toMatchObject({ tool: "tap", ok: false });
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
    expect(text).toContain('2 "Help"');
    await hub.tapElement(agent, undefined, 2);
  });

  it("looks again while an app that is opening shows nothing yet, but not for long", async () => {
    let looks = 0;
    let emptyLooks = 3;
    const empty = '<?xml version="1.0"?><hierarchy rotation="0"><node index="0" text="" resource-id="" class="android.widget.FrameLayout" package="com.example" content-desc="" clickable="false" enabled="true" focused="false" scrollable="false" bounds="[0,0][1080,2400]" /></hierarchy>';
    const { hub, agent, sleeps } = setup({
      advanceTimeOnSleep: true,
      adb: (args) => {
        if (!args.includes("uiautomator")) return undefined;
        looks += 1;
        return looks <= emptyLooks ? empty : ONE_BUTTON_DUMP;
      },
    });
    const device = { serial: "SERIAL1", state: "device" } as const;
    expect(await hub.settleUiTree(agent, device)).toContain("1 ");
    expect(looks).toBe(4);
    looks = 0;
    emptyLooks = 100;
    sleeps.length = 0;
    expect(await hub.settleUiTree(agent, device)).toContain("No elements found");
    expect(sleeps.reduce((sum, ms) => sum + ms, 0)).toBeLessThanOrEqual(2_900);
  });

  it("says that the screen is off instead of guessing why nothing was found", async () => {
    const { hub, agent } = setup({
      adb: (args) => {
        if (args.includes("power")) return "mWakefulness=Dozing";
        return args.includes("uiautomator") ? '<?xml version="1.0"?><hierarchy rotation="0"><node index="0" text="" resource-id="" class="android.widget.FrameLayout" package="com.example" content-desc="" clickable="false" enabled="true" focused="false" scrollable="false" bounds="[0,0][1080,2400]" /></hierarchy>' : undefined;
      },
    });
    const { text, elements } = await hub.uiTree(agent, undefined);
    expect(text).toContain("screen is off");
    expect(elements).toEqual([]);
  });

  it("waits for the fast reader page and keeps element numbers valid", async () => {
    let xml = ONE_BUTTON_DUMP;
    let reads = 0;
    const reader: NonNullable<HubDeps["reader"]> = {
      read: async () => {
        reads += 1;
        return { xml, size: { width: 1080, height: 2400 }, events: 1 };
      },
      stop: async () => undefined,
      running: () => true,
    };
    const { hub, agent, sleeps, inputs, runAdb } = setup({ reader, advanceTimeOnSleep: true });
    await hub.uiTree(agent, undefined);
    const device = await hub.tap(agent, undefined, { x: 288, y: 640 });
    xml = ONE_BUTTON_DUMP.replace(
      "</node></hierarchy>",
      '<node index="1" text="Help" resource-id="" class="android.widget.Button" package="com.example" content-desc="" clickable="true" enabled="true" focused="false" scrollable="false" bounds="[100,1500][980,1700]" /></node></hierarchy>',
    );
    sleeps.length = 0;
    reads = 0;
    const text = await hub.settleUiTree(agent, device);
    expect(text).toContain('2 "Help"');
    expect(sleeps).toEqual([40]);
    expect(reads).toBe(2);
    expect(runAdb.mock.calls.some(([args]) => args.includes("uiautomator"))).toBe(false);
    inputs.length = 0;
    await hub.tapElement(agent, undefined, 2);
    expect(inputs).toEqual([
      { kind: "touch", action: "down", x: 540, y: 1599, pointerId: 1 },
      { kind: "touch", action: "up", x: 540, y: 1599, pointerId: 1 },
    ]);
  });

  it("falls back to the 400 ms read when the fast reader fails in the middle", async () => {
    let xml = ONE_BUTTON_DUMP;
    let reads = 0;
    let failOnCall: number | undefined;
    const reader: NonNullable<HubDeps["reader"]> = {
      read: async () => {
        reads += 1;
        if (failOnCall !== undefined && reads >= failOnCall) return undefined;
        return { xml, size: { width: 1080, height: 2400 }, events: 1 };
      },
      stop: async () => undefined,
      running: () => true,
    };
    const { hub, agent, sleeps } = setup({
      reader,
      adb: (args) => (args.includes("uiautomator") ? xml : undefined),
      advanceTimeOnSleep: true,
    });
    await hub.uiTree(agent, undefined);
    const device = await hub.tap(agent, undefined, { x: 288, y: 640 });
    xml = ONE_BUTTON_DUMP.replace(
      "</node></hierarchy>",
      '<node index="1" text="Help" resource-id="" class="android.widget.Button" package="com.example" content-desc="" clickable="true" enabled="true" focused="false" scrollable="false" bounds="[100,1500][980,1700]" /></node></hierarchy>',
    );
    sleeps.length = 0;
    failOnCall = reads + 2;
    const text = await hub.settleUiTree(agent, device);
    expect(sleeps).toEqual([40, 400]);
    expect(text).toContain('2 "Help"');
    await hub.tapElement(agent, undefined, 2);
  });

  it("stops a fast settle when the agents are paused while waiting", async () => {
    let xml = ONE_BUTTON_DUMP;
    let reads = 0;
    let armed = false;
    let pausedHub: AgentHub | undefined;
    const reader: NonNullable<HubDeps["reader"]> = {
      read: async () => {
        reads += 1;
        if (armed && reads === 2) pausedHub?.setPaused(true);
        return { xml, size: { width: 1080, height: 2400 }, events: 1 };
      },
      stop: async () => undefined,
      running: () => true,
    };
    const fixture = setup({ reader, advanceTimeOnSleep: true });
    pausedHub = fixture.hub;
    await fixture.hub.uiTree(fixture.agent, undefined);
    const device = await fixture.hub.tap(fixture.agent, undefined, { x: 288, y: 640 });
    xml = ONE_BUTTON_DUMP.replace(
      "</node></hierarchy>",
      '<node index="1" text="Help" resource-id="" class="android.widget.Button" package="com.example" content-desc="" clickable="true" enabled="true" focused="false" scrollable="false" bounds="[100,1500][980,1700]" /></node></hierarchy>',
    );
    reads = 0;
    armed = true;
    await expect(fixture.hub.settleUiTree(fixture.agent, device)).rejects.toThrow(/paused all agents/);
  });

  it("does not return the page the user opened by hand when the remembered tree is old", async () => {
    let xml = ONE_BUTTON_DUMP;
    const reader: NonNullable<HubDeps["reader"]> = {
      read: async () => {
        return { xml, size: { width: 1080, height: 2400 }, events: 1 };
      },
      stop: async () => undefined,
      running: () => true,
    };
    const { hub, agent, sleeps, advanceTime } = setup({ reader, advanceTimeOnSleep: true });
    const tree = await hub.uiTree(agent, undefined);
    advanceTime(2_100);
    xml = ONE_BUTTON_DUMP.replace(
      "</node></hierarchy>",
      '<node index="1" text="Help" resource-id="" class="android.widget.Button" package="com.example" content-desc="" clickable="true" enabled="true" focused="false" scrollable="false" bounds="[100,1500][980,1700]" /></node></hierarchy>',
    );
    sleeps.length = 0;
    const text = await hub.settleUiTree(agent, tree.device);
    expect(text).toContain('2 "Help"');
    expect(sleeps).toEqual(Array.from({ length: 30 }, () => 40));
  });

  it("waits at least 400 ms when no tree was remembered before", async () => {
    let xml = ONE_BUTTON_DUMP;
    const reader: NonNullable<HubDeps["reader"]> = {
      read: async () => {
        return { xml, size: { width: 1080, height: 2400 }, events: 1 };
      },
      stop: async () => undefined,
      running: () => true,
    };
    const { hub, agent, sleeps } = setup({ reader, advanceTimeOnSleep: true });
    xml = ONE_BUTTON_DUMP.replace(
      "</node></hierarchy>",
      '<node index="1" text="Help" resource-id="" class="android.widget.Button" package="com.example" content-desc="" clickable="true" enabled="true" focused="false" scrollable="false" bounds="[100,1500][980,1700]" /></node></hierarchy>',
    );
    sleeps.length = 0;
    const text = await hub.settleUiTree(agent, { serial: "SERIAL1", state: "device" });
    expect(text).toContain('2 "Help"');
    expect(sleeps).toEqual(Array.from({ length: 10 }, () => 40));
  });

  it("forgets remembered trees when a device disconnects", async () => {
    let xml = ONE_BUTTON_DUMP;
    const reader: NonNullable<HubDeps["reader"]> = {
      read: async () => {
        return { xml, size: { width: 1080, height: 2400 }, events: 1 };
      },
      stop: async () => undefined,
      running: () => true,
    };
    const { hub, agent, sleeps, setDevices } = setup({ reader, advanceTimeOnSleep: true });
    const tree = await hub.uiTree(agent, undefined);
    setDevices("List of devices attached\n");
    await hub.listDevices();
    setDevices(DEVICES);
    xml = ONE_BUTTON_DUMP.replace(
      "</node></hierarchy>",
      '<node index="1" text="Help" resource-id="" class="android.widget.Button" package="com.example" content-desc="" clickable="true" enabled="true" focused="false" scrollable="false" bounds="[100,1500][980,1700]" /></node></hierarchy>',
    );
    sleeps.length = 0;
    const text = await hub.settleUiTree(agent, tree.device);
    expect(text).toContain('2 "Help"');
    expect(sleeps).toEqual(Array.from({ length: 10 }, () => 40));
  });

  it("forgets a remembered tree when an extra screen closes", async () => {
    let xml = ONE_BUTTON_DUMP;
    const reader: NonNullable<HubDeps["reader"]> = {
      read: async () => {
        return { xml, size: { width: 1080, height: 2400 }, events: 1 };
      },
      stop: async () => undefined,
      running: () => true,
    };
    const { hub, agent, sleeps } = setup({
      reader,
      advanceTimeOnSleep: true,
      androidDisplayId: (_serial, display) => (display === "virtual-1" ? 2 : undefined),
    });
    const tree = await hub.uiTree(agent, undefined, "virtual-1");
    await hub.stopScreen(agent, "SERIAL1", "virtual-1");
    xml = ONE_BUTTON_DUMP.replace(
      "</node></hierarchy>",
      '<node index="1" text="Help" resource-id="" class="android.widget.Button" package="com.example" content-desc="" clickable="true" enabled="true" focused="false" scrollable="false" bounds="[100,1500][980,1700]" /></node></hierarchy>',
    );
    sleeps.length = 0;
    const text = await hub.settleUiTree(agent, tree.device, "virtual-1");
    expect(text).toContain('2 "Help"');
    expect(sleeps).toEqual(Array.from({ length: 10 }, () => 40));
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
      "'https://example.com/path?a=1#top'",
    ]);
    expect(JSON.parse(log[0] ?? "{}")).toMatchObject({
      tool: "open_uri",
      summary: "opened https://example.com/path?a=1#top",
      ok: true,
    });
    expect(events.some((e) => e.kind === "permission" && e.prompt.capability === "control")).toBe(true);
    expect(events.some((e) => e.kind === "action" && e.action.kind === "launch")).toBe(true);
  });

  it("quotes a URI so shell characters such as & stay inside the argument", async () => {
    const { hub, agent, runAdb } = setup();
    await hub.openUri(agent, undefined, "https://example.com/search?q=a&next=/x;reboot");
    expect(runAdb).toHaveBeenCalledWith([
      "-s",
      "SERIAL1",
      "shell",
      "am",
      "start",
      "-a",
      "android.intent.action.VIEW",
      "-d",
      "'https://example.com/search?q=a&next=/x;reboot'",
    ]);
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
    expect(runAdb).toHaveBeenCalledWith([
      "-s",
      "SERIAL1",
      "shell",
      "am",
      "start",
      "-a",
      "'android.settings.WIFI_SETTINGS'",
    ]);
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

  it("starts and stops camera mode for an agent with permission, activity and a visible owner", async () => {
    const started: Array<{ settings: CameraSettings; startedBy: string | undefined }> = [];
    let state: CameraModeState = { running: false, mic: false, phoneSpeaker: false };
    const info: CameraModeInfo = {
      virtualCamera: { available: true, backend: "v4l2loopback" },
      virtualMic: { available: false, backend: "pipewire", reason: "missing tools" },
      platform: "linux",
    };
    const camera: CameraControl = {
      state: () => state,
      info: async () => info,
      start: async (settings, startedBy) => {
        started.push({ settings, startedBy });
        state = {
          running: true,
          serial: settings.serial,
          mic: settings.mic,
          phoneSpeaker: settings.phoneSpeaker,
          ...(settings.audioOnly ? { audioOnly: true } : {}),
          ...(startedBy === undefined ? {} : { startedBy }),
          cameraFacing: "front",
        };
      },
      stop: () => {
        state = { running: false, mic: false, phoneSpeaker: false };
      },
    };
    const fixture = setup({ camera });
    const result = await fixture.hub.startCamera(fixture.agent, undefined, {
      camera: "front",
      audioSource: "mic",
      audioSampleRate: 44_100,
      audioChannels: 1,
      audioBufferMs: 160,
    });
    expect(started).toHaveLength(1);
    expect(started[0]?.startedBy).toBe("claude-code");
    expect(started[0]?.settings).toMatchObject({
      serial: "SERIAL1",
      audioOnly: false,
      camera: { kind: "facing", facing: "front" },
      mic: true,
      phoneSpeaker: false,
      audioSampleRate: 44_100,
      audioChannels: 1,
      audioBufferMs: 160,
      pro: {},
    });
    expect(result.state.startedBy).toBe("claude-code");
    expect(fixture.events.filter((event) => event.kind === "permission").map((event) => event.prompt.capability)).toEqual(
      expect.arrayContaining(["front_camera", "mic"]),
    );
    const activity = fixture.events.find((event) => event.kind === "activity");
    expect(activity).toMatchObject({ kind: "activity", entry: { tool: "start_camera", ok: true } });
    expect(fixture.log.some((line) => JSON.parse(line).tool === "start_camera")).toBe(true);

    const status = await fixture.hub.cameraStatus();
    expect(status.state).toMatchObject({ running: true, startedBy: "claude-code" });
    expect(status.info).toEqual(info);

    const stopped = await fixture.hub.stopCamera(fixture.agent, undefined);
    expect(stopped.stopped).toBe(true);
    expect(stopped.state.running).toBe(false);
    expect(fixture.log.some((line) => JSON.parse(line).tool === "stop_camera")).toBe(true);
  });

  it("starts audio-only mode with microphone or device audio permission and no camera permission", async () => {
    const started: CameraSettings[] = [];
    let state: CameraModeState = { running: false, mic: false, phoneSpeaker: false };
    const camera: CameraControl = {
      state: () => state,
      start: async (settings) => {
        started.push(settings);
        state = { running: true, serial: settings.serial, mic: settings.mic, phoneSpeaker: settings.phoneSpeaker, audioOnly: true };
      },
      stop: () => undefined,
    };
    const fixture = setup({ camera });
    await fixture.hub.startCamera(fixture.agent, "SERIAL1", { audioOnly: true, audioSource: "output" });
    expect(started[0]).toMatchObject({ audioOnly: true, mic: false, phoneSpeaker: true });
    expect(started[0]?.pro).toBeUndefined();
    const prompts = fixture.events
      .filter((event) => event.kind === "permission")
      .map((event) => event.prompt.capability);
    expect(prompts).toEqual(["device_audio"]);

    const fixture2 = setup({ camera });
    await expect(
      fixture2.hub.startCamera(fixture2.agent, undefined, { audioOnly: true, audioSource: "none" }),
    ).rejects.toThrow(/audio_source/);
  });

  it("does not start camera mode when the user denies camera permission", async () => {
    const start = vi.fn<(settings: CameraSettings, startedBy?: string) => Promise<void>>();
    const camera: CameraControl = {
      state: () => ({ running: false, mic: false, phoneSpeaker: false }),
      start,
      stop: () => undefined,
    };
    const fixture = setup({ camera, allow: false });
    await expect(
      fixture.hub.startCamera(fixture.agent, undefined, { camera: "back" }),
    ).rejects.toThrow(/did not allow/);
    expect(start).not.toHaveBeenCalled();
    expect(fixture.events.some((event) => event.kind === "activity" && event.entry.ok === false)).toBe(true);
  });

  it("checks the other side's permission when set_camera changes lens, and takes photos and records with camera permission", async () => {
    const main: Lens = lensSchema.parse({
      id: "0",
      facing: "back",
      automatic: true,
      equivalentMm: 24,
      aperture: 1.85,
      zoom: [0.55, 30],
      iso: [48, 1142],
      shutterNs: [26_503, 8_310_343_667],
      ev: { min: -4, max: 4, step: 1 / 6 },
      nearestFocus: 9.5,
      focusPoint: true,
      whiteBalance: ["auto", "daylight"],
      kelvin: true,
      stabilization: ["off", "optical"],
      processing: ["fast", "high"],
      torchLevels: 1,
      raw: true,
      video: [{ width: 1920, height: 1080, maxFps: 60 }],
      photo: [{ width: 4080, height: 3072 }],
    });
    const front: Lens = { ...main, id: "1", facing: "front" };
    let state: CameraModeState = {
      running: true,
      serial: "SERIAL1",
      mic: false,
      phoneSpeaker: false,
      cameraFacing: "back",
      pro: { lenses: [main, front], settings: DEFAULT_PRO_SETTINGS },
    };
    const changes: unknown[] = [];
    const photos: unknown[] = [];
    const startedSettings: CameraSettings[] = [];
    let recorded = false;
    const camera: CameraControl = {
      state: () => state,
      start: async (settings) => {
        startedSettings.push(settings);
      },
      stop: () => undefined,
      lenses: async () => [main, front],
      change: async (_serial, change) => {
        changes.push(change);
        const settings = proSettingsSchema.parse({
          ...DEFAULT_PRO_SETTINGS,
          ...Object.fromEntries(Object.entries(change).filter(([, value]) => value !== undefined)),
        });
        state = { ...state, cameraFacing: "front", pro: { lenses: [main, front], settings } };
        return settings;
      },
      photo: async (_serial, request) => {
        photos.push(request);
        return {
          files: ["/videos/Ghosthands/Camera/photo.jpg"],
          taken: [
            {
              format: "jpeg",
              width: 4080,
              height: 3072,
              iso: 100,
              shutterNs: 4_000_000,
              aperture: 1.85,
              equivalentMm: 24,
              ev: 0,
              bytes: 4,
            },
          ],
          settings: { ...DEFAULT_PRO_SETTINGS, lens: "1" },
          preview: { jpeg: Uint8Array.from([0xff, 0xd8]), width: 1280, height: 960 },
        };
      },
      recordStart: async () => {
        recorded = true;
        return { folder: "/videos/Ghosthands/Camera" };
      },
      recordStop: async () => {
        recorded = false;
        return { files: ["/videos/Ghosthands/Camera/video.mp4"] };
      },
    };
    const fixture = setup({ camera });
    const lenses = await fixture.hub.cameraLenses(fixture.agent, "SERIAL1");
    expect(lenses.lenses.map((lens) => lens.id)).toEqual(["0", "1"]);
    expect(lenses.lenses[0]?.closest_focus_m).toBe(0.11);

    const changed = await fixture.hub.setCamera(fixture.agent, "SERIAL1", { lens: "front", iso: 200 });
    expect(changes).toEqual([{ lens: "1", iso: 200 }]);
    expect(changed.settings).toMatchObject({ lens: "1", iso: 200 });
    expect(
      fixture.events.filter((event) => event.kind === "permission").map((event) => event.prompt.capability),
    ).toEqual(["front_camera"]);

    await fixture.hub.startCamera(fixture.agent, "SERIAL1", {
      lens: "front",
      iso: 400,
      width: 1920,
      height: 1080,
      fps: 60,
    });
    expect(startedSettings[0]).toMatchObject({
      camera: { kind: "facing", facing: "front" },
      pro: { lens: "1", iso: 400, width: 1920, height: 1080, fps: 60 },
    });

    const taken = await fixture.hub.takePhoto(fixture.agent, "SERIAL1", {
      format: "jpeg",
      quality: 95,
      count: 1,
      flash: false,
    });
    expect(photos).toHaveLength(1);
    expect(taken.files).toEqual(["/videos/Ghosthands/Camera/photo.jpg"]);
    expect(taken.preview?.jpeg).toEqual(Uint8Array.from([0xff, 0xd8]));

    const started = await fixture.hub.recordCamera(fixture.agent, "SERIAL1", "start");
    expect(started.folder).toBe("/videos/Ghosthands/Camera");
    expect(recorded).toBe(true);
    const stopped = await fixture.hub.recordCamera(fixture.agent, "SERIAL1", "stop");
    expect(stopped.files).toEqual(["/videos/Ghosthands/Camera/video.mp4"]);
    expect(fixture.log.some((line) => JSON.parse(line).tool === "set_camera")).toBe(true);
    expect(fixture.log.some((line) => JSON.parse(line).tool === "take_photo")).toBe(true);
    expect(fixture.log.some((line) => JSON.parse(line).tool === "record_camera")).toBe(true);

    const status = await fixture.hub.cameraStatus("SERIAL1", fixture.agent);
    expect(status.lenses?.map((lens) => lens.id)).toEqual(["0", "1"]);
    expect(status.state.pro).toMatchObject({ settings: { iso: 200 } });
  });
});

describe("persistent permissions", () => {
  it("remembers always allow across hubs, still stops when paused, and can be revoked", async () => {
    let saved = "";
    const file = {
      read: () => (saved === "" ? undefined : saved),
      write: (text: string) => {
        saved = text;
      },
    };
    const store = new PermissionStore(file);
    const first = setup({ answer: "always", permissionStore: store });
    await first.hub.tap(first.agent, undefined, { x: 288, y: 640 });
    const prompts = first.events.filter((event) => event.kind === "permission");
    expect(prompts).toHaveLength(1);
    expect(first.hub.state().permissions).toHaveLength(1);
    expect(saved).toContain("claude-code");

    // A second call, including a view call covered by control, asks nothing again.
    await first.hub.tap(first.agent, undefined, { x: 288, y: 640 });
    await first.hub.screenshot(first.agent, undefined);
    expect(first.events.filter((event) => event.kind === "permission")).toHaveLength(1);

    // A fresh hub reading the same file allows without any prompt, even with deny answers configured.
    const restarted = setup({ answer: "deny", permissionStore: new PermissionStore(file) });
    await restarted.hub.tap(restarted.agent, undefined, { x: 288, y: 640 });
    expect(restarted.events.some((event) => event.kind === "permission")).toBe(false);

    // Pause still stops everything, even a remembered grant.
    restarted.hub.setPaused(true);
    await expect(restarted.hub.tap(restarted.agent, undefined, { x: 288, y: 640 })).rejects.toThrow(/paused/);
    restarted.hub.setPaused(false);

    const grant = first.hub.state().permissions[0];
    if (grant === undefined) throw new Error("expected a saved permission");
    expect(first.hub.revokePermission("missing")).toBe(false);
    expect(first.hub.revokePermission(grant.id)).toBe(true);
    expect(first.hub.state().permissions).toEqual([]);
    await first.hub.tap(first.agent, undefined, { x: 288, y: 640 });
    expect(first.events.filter((event) => event.kind === "permission")).toHaveLength(2);
  });
});

describe("named tokens in the hub", () => {
  it("fixes the session name and colour, marks it verified and cleans up on revoke", async () => {
    const { hub, agent, events, log } = setup();
    hub.closeSession(agent);
    const session = hub.openSession(
      createSession("named-1", { kind: "named", id: "token-1", name: "Nightly Check", slot: 3 }),
      "ignored client",
    );
    expect(session).toMatchObject({ nickname: "nightly-check", slot: 3, verified: true, nameLocked: true });
    expect(hub.state().connected).toEqual([{ nickname: "nightly-check", slot: 3, verified: true }]);
    expect(() => hub.setNickname(session, "other")).toThrow(/Agents and permissions/);

    await hub.tap(session, undefined, { x: 288, y: 640 });
    const prompt = events.find((event) => event.kind === "permission");
    expect(prompt).toMatchObject({
      kind: "permission",
      prompt: { agentName: "nightly-check", slot: 3, verified: true },
    });
    expect(JSON.parse(log[0] ?? "{}")).toMatchObject({
      agentName: "nightly-check",
      verified: true,
      summary: "tapped at (288, 640)",
    });

    hub.revokeNamedToken("nightly-check");
    expect(hub.state().connected).toEqual([]);
  });
});

describe("QA tools through the hub", () => {
  it("finds elements by text, id, description and class with bounds in screenshot pixels", async () => {
    const { hub, agent, log } = setup({ adb: dumpReply });
    const byText = await hub.findElements(agent, undefined, { text: "Sign in" });
    expect(byText).toMatchObject({
      found: true,
      size: { width: 576, height: 1280 },
      elements: [
        {
          text: "Sign in",
          id: "com.example:id/login",
          class: "android.widget.Button",
          bounds: { left: 53, top: 587, right: 523, bottom: 693 },
          center: { x: 288, y: 640 },
          flags: ["clickable"],
        },
      ],
    });
    expect((await hub.findElements(agent, undefined, { resourceId: "login" })).found).toBe(true);
    expect((await hub.findElements(agent, undefined, { className: "android.widget.Button" })).found).toBe(true);
    expect((await hub.findElements(agent, undefined, { description: "missing" })).found).toBe(false);
    await expect(hub.findElements(agent, undefined, {})).rejects.toThrow(/at least one/);
    expect(JSON.parse(log[0] ?? "{}")).toMatchObject({ tool: "find_element", summary: "searched for an element" });
  });

  it("waits for an element with a bounded timeout and can tap it by selector", async () => {
    let dumps = 0;
    const { hub, agent, inputs, sleeps } = setup({
      adb: (args) => {
        if (!args.includes("uiautomator")) return undefined;
        dumps++;
        return dumps === 1 ? ONE_BUTTON_DUMP.replace("Sign in", "Loading") : ONE_BUTTON_DUMP;
      },
    });
    const appeared = await hub.waitForElement(agent, undefined, { text: "Sign in" }, 1000);
    expect(appeared.found).toBe(true);
    expect(sleeps).toEqual([100]);
    expect(appeared.elements[0]?.center).toEqual({ x: 288, y: 640 });

    const missing = setup({ adb: dumpReply });
    const timedOut = await missing.hub.waitForElement(missing.agent, undefined, { text: "Nope" }, 500);
    expect(timedOut.found).toBe(false);
    expect(timedOut.elements).toEqual([]);
    expect(missing.sleeps).toEqual([100, 100, 100, 100, 100]);

    inputs.length = 0;
    await hub.tapElementBySelector(agent, undefined, { text: "Sign in" });
    expect(inputs).toEqual([
      { kind: "touch", action: "down", x: 540, y: 1200, pointerId: 1 },
      { kind: "touch", action: "up", x: 540, y: 1200, pointerId: 1 },
    ]);
    await expect(hub.tapElementBySelector(agent, undefined, { text: "Missing" })).rejects.toThrow(/No element matching/);
  });

  it("installs an APK from a validated file path with adb install arguments", async () => {
    const apkStat = vi.fn<(path: string) => { readonly isFile: boolean; readonly size: number } | undefined>(
      (path) =>
        path === "C:\\apps\\app.apk"
          ? { isFile: true, size: 1234 }
          : path === "C:\\apps\\empty.apk"
            ? { isFile: true, size: 0 }
            : path === "C:\\apps\\folder.apk"
              ? { isFile: false, size: 0 }
              : undefined,
    );
    const { hub, agent, runAdb, log, events } = setup({
      apkStat,
      adb: (args) => (args.includes("install") ? "Performing Streamed Install\nSuccess\n" : undefined),
    });
    await hub.installApk(agent, undefined, "C:\\apps\\app.apk");
    expect(runAdb).toHaveBeenCalledWith(
      ["-s", "SERIAL1", "install", "-r", "C:\\apps\\app.apk"],
      { timeoutMs: 120_000 },
    );
    expect(events.some((event) => event.kind === "permission" && event.prompt.capability === "control")).toBe(true);
    expect(JSON.parse(log[0] ?? "{}")).toMatchObject({
      tool: "install_apk",
      summary: "installed app.apk",
      ok: true,
    });

    await expect(hub.installApk(agent, undefined, "relative.apk")).rejects.toThrow(/full path/i);
    await expect(hub.installApk(agent, undefined, "C:\\apps\\missing.apk")).rejects.toThrow(/not found/);
    await expect(hub.installApk(agent, undefined, "C:\\apps\\folder.apk")).rejects.toThrow(/not a file/);
    await expect(hub.installApk(agent, undefined, "C:\\apps\\empty.apk")).rejects.toThrow(/empty/);

    const failed = setup({ apkStat, adb: (args) => (args.includes("install") ? "Failure [INSTALL_FAILED_INVALID_APK]\n" : undefined) });
    await expect(failed.hub.installApk(failed.agent, undefined, "C:\\apps\\app.apk")).rejects.toThrow(/invalid apk/);
  });

  it("clears app data with control permission and logs it", async () => {
    const { hub, agent, runAdb, log, events } = setup({
      adb: (args) => (args.includes("pm") ? "Success\n" : undefined),
    });
    await hub.clearAppData(agent, undefined, "com.example.app");
    expect(runAdb).toHaveBeenCalledWith(
      ["-s", "SERIAL1", "shell", "pm", "clear", "'com.example.app'"],
      { timeoutMs: 20_000 },
    );
    expect(events.some((event) => event.kind === "permission" && event.prompt.capability === "control")).toBe(true);
    expect(JSON.parse(log[0] ?? "{}")).toMatchObject({
      tool: "clear_app_data",
      summary: "cleared the data of com.example.app",
      ok: true,
    });
    await expect(hub.clearAppData(agent, undefined, "not a package")).rejects.toThrow(/not an app package/);

    const failed = setup({ adb: (args) => (args.includes("pm") ? "Failed\n" : undefined) });
    await expect(failed.hub.clearAppData(failed.agent, undefined, "com.example.app")).rejects.toThrow(/Could not clear/);
  });

  it("reads a bounded logcat with optional tag and package filters", async () => {
    const { hub, agent, runAdb, events, log } = setup({
      adb: (args) => {
        if (args.includes("pidof")) return "123 456\n";
        if (args.includes("logcat")) return "one\ntwo\nthree\n";
        return undefined;
      },
    });
    const last = await hub.logcat(agent, undefined, { lines: 2 });
    expect(last.lines).toEqual(["two", "three"]);
    expect(runAdb).toHaveBeenCalledWith(
      ["-s", "SERIAL1", "shell", "logcat", "-d", "-t", "2"],
      { timeoutMs: 8000 },
    );

    await hub.logcat(agent, undefined, { lines: 5, tag: "MyTag" });
    expect(runAdb).toHaveBeenCalledWith(
      ["-s", "SERIAL1", "shell", "logcat", "-d", "-t", "5", "-s", "MyTag:V"],
      { timeoutMs: 8000 },
    );

    await hub.logcat(agent, undefined, { lines: 5, package: "com.example.app" });
    expect(runAdb).toHaveBeenCalledWith(["-s", "SERIAL1", "shell", "pidof", "'com.example.app'"], { timeoutMs: 4000 });
    expect(runAdb).toHaveBeenCalledWith(
      ["-s", "SERIAL1", "shell", "logcat", "-d", "-t", "5", "--pid=123,456"],
      { timeoutMs: 8000 },
    );
    expect(events.some((event) => event.kind === "permission" && event.prompt.capability === "view")).toBe(true);
    expect(JSON.parse(log[0] ?? "{}")).toMatchObject({ tool: "logcat", summary: "read the last 2 log lines" });

    const stopped = setup({ adb: (args) => (args.includes("pidof") ? "" : "one\n") });
    expect((await stopped.hub.logcat(stopped.agent, undefined, { lines: 5, package: "com.example.app" })).lines).toEqual([]);
    await expect(hub.logcat(agent, undefined, { lines: 5, tag: "bad tag" })).rejects.toThrow(/logcat tag/);
    await expect(hub.logcat(agent, undefined, { lines: 5, package: "bad" })).rejects.toThrow(/not an app package/);
  });

  it("reads and sets the phone clipboard behind the clipboard permission", async () => {
    const { hub, agent, events, clips, log } = setup({ clipboard: "phone secret" });
    const got = await hub.getClipboard(agent, undefined);
    expect(got.text).toBe("phone secret");
    expect(events.some((event) => event.kind === "permission" && event.prompt.capability === "clipboard")).toBe(true);

    await hub.setClipboard(agent, undefined, "new secret");
    expect(clips).toEqual([{ serial: "SERIAL1", text: "new secret", display: "main" }]);
    expect(log).toHaveLength(2);
    expect(log.join("")).not.toContain("new secret");
    expect(log.join("")).not.toContain("phone secret");
    expect(JSON.parse(log[1] ?? "{}")).toMatchObject({
      tool: "set_clipboard",
      summary: "changed the phone's clipboard",
      ok: true,
    });

    hub.setPaused(true);
    await expect(hub.getClipboard(agent, undefined)).rejects.toThrow(/paused/);
    await expect(hub.setClipboard(agent, undefined, "x")).rejects.toThrow(/paused/);
  });
});

it("keeps a yes for an empty browser apart from a saved session, where someone is signed in", async () => {
  const { hub, events } = setup();
  const agent = createSession("navigator");
  hub.openSession(agent, "navigator");
  const asked = () => events.flatMap((event) => (event.kind === "permission" ? [{ site: event.prompt.site, session: event.prompt.session }] : []));
  await hub.askForBrowser(agent, "control", "https://shop.example:8443");
  await hub.askForBrowser(agent, "control", "https://shop.example:8443");
  expect(asked()).toEqual([{ site: "https://shop.example:8443", session: undefined }]);
  await hub.askForBrowser(agent, "control", "https://shop.example:8443", "work");
  await hub.askForBrowser(agent, "control", "https://shop.example:8443", "home");
  await hub.askForBrowser(agent, "control", undefined, "work");
  expect(asked().slice(1)).toEqual([
    { site: "https://shop.example:8443", session: "work" },
    { site: "https://shop.example:8443", session: "home" },
    { site: "", session: "work" },
  ]);
});

function focusedFieldDump(name: string, password: boolean): string {
  return `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0"><node index="0" text="" resource-id="" class="android.widget.FrameLayout" package="com.example" content-desc="" clickable="false" enabled="true" focused="false" scrollable="false" bounds="[0,0][1080,2400]"/><node index="1" text="" resource-id="com.example:id/field" class="android.widget.EditText" package="com.example" content-desc="${name}" clickable="true" enabled="true" focused="true" password="${password}" scrollable="false" bounds="[100,100][900,200]"/></hierarchy>UI hierchary dumped to: /dev/tty`;
}

describe("AgentHub macro trail", () => {
  it("remembers phone key, typing, launching and user panel input", async () => {
    let dump = focusedFieldDump("Search", false);
    const { hub, agent } = setup({ adb: (args) => (args.includes("uiautomator") ? dump : undefined) });
    const trail = new MacroTrail();
    hub.setMacroTrail(trail);
    await hub.key(agent, undefined, "enter");
    await hub.typeText(agent, undefined, "hello");
    await hub.launchApp(agent, undefined, "com.example");
    const draft = trail.lastMacroSteps("SERIAL1", { agentId: agent.id });
    expect(draft.steps.map((step) => step.kind)).toEqual(["press", "type", "launch_app"]);
    expect(draft.steps[0]).toEqual({ kind: "press", key: "enter" });
    expect(draft.steps[1]).toEqual({ kind: "type", text: "{{search}}" });
    expect(draft.steps[2]).toEqual({ kind: "launch_app", package: "com.example" });
    expect(trail.lastMacroSteps("SERIAL1", { agentId: "someone-else" }).steps).toEqual([]);

    trail.startRecording();
    hub.recordUserScreenInput("SERIAL1", { kind: "text", text: "hi" }, "main");
    await vi.waitFor(() => expect(trail.recordingState().draft?.steps.at(-1)).toEqual({ kind: "type", text: "hi" }), 2_000);
    const draftAfter = trail.stopRecording().draft;
    expect(draftAfter?.steps.at(-1)).toEqual({ kind: "type", text: "hi" });
    expect(draftAfter?.choices).toEqual([{ slot: "phone", device: "SERIAL1" }]);
  });

  it("reads the focused phone field fresh and treats unknown typing as secret", async () => {
    let dump = focusedFieldDump("Search", false);
    const { hub, advanceTime } = setup({ adb: (args) => (args.includes("uiautomator") ? dump : undefined) });
    const trail = new MacroTrail();
    hub.setMacroTrail(trail);
    trail.startRecording();
    hub.recordUserScreenInput("SERIAL1", { kind: "text", text: "a" }, "main");
    await vi.waitFor(() => expect(trail.recordingState().draft?.steps.at(-1)).toEqual({ kind: "type", text: "a" }), 2_000);
    dump = focusedFieldDump("Password", true);
    hub.recordUserScreenInput("SERIAL1", { kind: "key", keycode: 3, ctrl: false }, "main");
    await vi.waitFor(() => expect(trail.recordingState().draft?.steps.some((step) => step.kind === "press")).toBe(true), 2_000);
    hub.recordUserScreenInput("SERIAL1", { kind: "text", text: "b" }, "main");
    await vi.waitFor(() => expect(trail.recordingState().draft?.steps.at(-1)).toEqual({ kind: "type", text: "{{password}}" }), 2_000);
    expect(JSON.stringify(trail.recordingState())).not.toContain("\"b\"");

    dump = focusedFieldDump("Search", false);
    advanceTime(1_500);
    hub.recordUserScreenInput("SERIAL1", { kind: "text", text: "c" }, "main");
    await vi.waitFor(() => expect(trail.recordingState().draft?.steps.at(-1)).toEqual({ kind: "type", text: "c" }), 2_000);

    dump = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0"><node index="0" text="" resource-id="" class="android.widget.FrameLayout" package="com.example" content-desc="" clickable="false" enabled="true" focused="false" scrollable="false" bounds="[0,0][1080,2400]"/></hierarchy>UI hierchary dumped to: /dev/tty`;
    advanceTime(1_500);
    hub.recordUserScreenInput("SERIAL1", { kind: "text", text: "hunter2" }, "main");
    await vi.waitFor(() => expect(trail.recordingState().draft?.notes).toContain("Typing in an unknown field was left out. It is a blank now."), 2_000);
    const stopped = trail.stopRecording();
    expect(JSON.stringify(stopped)).not.toContain("hunter2");
    expect(stopped.draft?.steps.at(-1)).toMatchObject({ kind: "type" });
    expect(JSON.stringify(stopped.draft?.steps.at(-1))).toMatch(/\{\{password2?\}\}/);
  });

  it("keeps no letter of a password when the phone moves the focus on its own", async () => {
    let reads = 0;
    const { hub } = setup({
      adb: (args) => {
        if (!args.includes("uiautomator")) return undefined;
        reads += 1;
        // The first look still sees the field before.
        return reads === 1 ? focusedFieldDump("Search", false) : focusedFieldDump("Password", true);
      },
    });
    const trail = new MacroTrail();
    hub.setMacroTrail(trail);
    trail.startRecording();
    for (const letter of "hunter2") hub.recordUserScreenInput("SERIAL1", { kind: "text", text: letter }, "main");
    await hub.settleUserInput();
    const stopped = trail.stopRecording();
    expect(stopped.draft?.steps).toEqual([{ kind: "launch_app", package: "com.example" }, { kind: "type", text: "{{password}}" }]);
  });

  it("puts fast typing together and has all of it when the recording stops", async () => {
    const { hub } = setup({ adb: (args) => (args.includes("uiautomator") ? focusedFieldDump("Search", false) : undefined) });
    const trail = new MacroTrail();
    hub.setMacroTrail(trail);
    trail.startRecording();
    for (const letter of "pizza") hub.recordUserScreenInput("SERIAL1", { kind: "text", text: letter }, "main");
    await hub.settleUserInput();
    expect(trail.stopRecording().draft?.steps).toEqual([{ kind: "launch_app", package: "com.example" }, { kind: "type", text: "pizza" }]);
  });

  it("leaves out taps on the phone's own keyboard", async () => {
    const dump = focusedFieldDump("Password", true).replace("</hierarchy>", `<node index="2" text="" resource-id="" class="android.inputmethodservice.Keyboard$Key" package="com.google.android.inputmethod.latin" content-desc="h" clickable="true" enabled="true" focused="false" scrollable="false" bounds="[0,1800][200,2000]"/></hierarchy>`);
    const { hub } = setup({ adb: (args) => (args.includes("uiautomator") ? dump : undefined) });
    const trail = new MacroTrail();
    hub.setMacroTrail(trail);
    trail.startRecording();
    hub.recordUserScreenInput("SERIAL1", { kind: "touch", action: "down", x: 100, y: 1900 }, "main");
    hub.recordUserScreenInput("SERIAL1", { kind: "touch", action: "up", x: 100, y: 1900 }, "main");
    await hub.settleUserInput();
    const { draft } = trail.stopRecording();
    expect(draft?.steps).toEqual([]);
    expect(draft?.notes.join()).toContain("own keyboard was left out");
  });

  it("never starts a reader on the phone while nothing is recorded", async () => {
    const adb = vi.fn<(args: readonly string[]) => string | undefined>(() => undefined);
    const { hub } = setup({ adb });
    hub.setMacroTrail(new MacroTrail());
    hub.recordUserScreenInput("SERIAL1", { kind: "touch", action: "down", x: 100, y: 1900 }, "main");
    hub.recordUserScreenInput("SERIAL1", { kind: "touch", action: "up", x: 100, y: 1900 }, "main");
    hub.recordUserScreenInput("SERIAL1", { kind: "text", text: "a" }, "main");
    await hub.settleUserInput();
    expect(adb).not.toHaveBeenCalled();
  });

  it("records the user's phone scroll direction from the video deltas", async () => {
    const { hub } = setup();
    const trail = new MacroTrail();
    hub.setMacroTrail(trail);
    hub.recordUserScreenInput("SERIAL1", { kind: "scroll", x: 10, y: 10, dx: 0, dy: -3 }, "main");
    await vi.waitFor(() => expect(trail.lastMacroSteps("SERIAL1").steps).toHaveLength(1), 2_000);
    expect(trail.lastMacroSteps("SERIAL1").steps[0]).toMatchObject({ kind: "scroll", direction: "down" });
    hub.recordUserScreenInput("SERIAL1", { kind: "scroll", x: 10, y: 10, dx: -2, dy: 0 }, "main");
    await vi.waitFor(() => expect(trail.lastMacroSteps("SERIAL1").steps).toHaveLength(2), 2_000);
    expect(trail.lastMacroSteps("SERIAL1").steps[1]).toMatchObject({ kind: "scroll", direction: "right" });
    hub.noteUserInput("SERIAL1");
    expect(trail.lastMacroSteps("SERIAL1").steps).toHaveLength(2);
  });

  it("uses the user's shared policy for risky questions, with nothing asked in YOLO and always kept always", async () => {
    const { hub, events } = setup();
    const user = { id: "user", nickname: "you", slot: 1 };
    const permissions = (): number => events.filter((event) => event.kind === "permission").length;
    hub.setAgentPolicy(null, { level: "yolo", unasked: [] });
    events.length = 0;
    expect(await hub.askForBrowserClick(user, "browser-1", { kind: "buy", label: "Buy", app: "", high: false })).toBe("allow");
    expect(permissions()).toBe(0);
    expect(await hub.requireUserClick(user, "get_token", "get the token", "admin")).toBeUndefined();
    expect(permissions()).toBe(1);
    hub.setAgentPolicy(null, { level: "ask", unasked: [] });
    events.length = 0;
    const asking = hub.askForBrowserClick(user, "browser-1", { kind: "buy", label: "Buy again", app: "", high: false });
    await vi.waitFor(() => expect(permissions()).toBe(1));
    await expect(asking).resolves.toBe("allow");
  });
});
