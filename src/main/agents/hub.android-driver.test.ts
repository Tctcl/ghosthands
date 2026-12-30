import { describe, expect, it, vi } from "vitest";
import type { AgentsEvent } from "../../shared/agents.js";
import type { ScreenInput } from "../../shared/screen.js";
import type { AdbRunner } from "../adb.js";
import { AdapterStore } from "../adapters/store.js";
import { AgentHub, type ScreenControl } from "./hub.js";
import { createSession } from "./identity.js";

const DEVICES = "List of devices attached\nSERIAL1  device model:Pixel_8\n";
const AWAKE = "Power Manager State:\n  mWakefulness=Awake\n";
const ASLEEP = "Power Manager State:\n  mWakefulness=Asleep\n";
const ONE_BUTTON_DUMP = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0">
<node index="0" text="" resource-id="" class="android.widget.FrameLayout" package="com.example" content-desc="" clickable="false" enabled="true" focused="false" scrollable="false" bounds="[0,0][1080,2400]">
<node index="0" text="Sign in" resource-id="com.example:id/login" class="android.widget.Button" package="com.example" content-desc="" clickable="true" enabled="true" focused="false" scrollable="false" bounds="[100,1100][980,1300]" />
</node></hierarchy>`;

function screenWith(label: string, top = 1000): string {
  return `<hierarchy><node text="" class="android.widget.FrameLayout" package="com.shop" clickable="false" enabled="true" bounds="[0,0][1000,2000]"/>` +
    `<node text="${label}" class="android.widget.Button" package="com.shop" clickable="true" enabled="true" bounds="[100,${top}][900,${top + 100}]"/></hierarchy>`;
}

function setup(
  options: {
    readonly power?: string;
    readonly xml?: string;
    readonly reader?: boolean;
    readonly size?: { readonly width: number; readonly height: number };
    readonly onTapPrompt?: () => string;
    readonly adapters?: AdapterStore;
    readonly onInput?: (input: ScreenInput) => void;
  } = {},
) {
  const events: AgentsEvent[] = [];
  const inputs: ScreenInput[] = [];
  const order: string[] = [];
  const wakes: string[] = [];
  const sleeps: number[] = [];
  const size = options.size ?? { width: 1080, height: 2400 };
  let power = options.power ?? AWAKE;
  let devices = DEVICES;
  let xml = options.xml ?? ONE_BUTTON_DUMP;
  let reads = 0;
  let time = Date.parse("2026-01-01T00:00:00Z");
  let sleepHook: (() => Promise<void> | void) | undefined;
  const screens: ScreenControl = {
    isRunning: () => true,
    size: () => size,
    waitRunning: async () => undefined,
    input: (_serial, input) => {
      inputs.push(input);
      if (input.kind === "touch" && input.action === "down") order.push("input");
      options.onInput?.(input);
    },
    startApp: () => undefined,
    wake: (serial) => {
      wakes.push(serial);
      order.push("wake");
    },
    pasteText: () => undefined,
  };
  const runAdb = vi.fn<AdbRunner>(async (args) => {
    if (args[0] === "devices") return Buffer.from(devices);
    if (args.includes("power")) return Buffer.from(power);
    if (args.includes("window")) return Buffer.from("  mCurrentFocus=Window{1 u0 com.example/.Main}\n");
    if (args.includes("uiautomator")) {
      order.push("read");
      return Buffer.from(xml);
    }
    return Buffer.from("");
  });
  let hub: AgentHub;
  hub = new AgentHub({
    screens,
    runAdb,
    ...(options.reader === true
      ? {
          reader: {
            read: async () => {
              reads += 1;
              order.push("read");
              return { xml, size, events: 1 };
            },
            stop: async () => undefined,
            running: () => true,
          },
        }
      : {}),
    port: 47110,
    tokenStored: () => "plain",
    send: (event) => {
      events.push(event);
      if (event.kind === "permission") {
        if (event.prompt.tap !== undefined && options.onTapPrompt !== undefined) {
          xml = options.onTapPrompt();
        }
        queueMicrotask(() => hub.answerPermission(event.prompt.id, "allow"));
      }
      if (event.kind === "capture") hub.captureResult({ id: event.id, ok: true, data: new Uint8Array([0xff, 0xd8]) });
    },
    appendLog: () => undefined,
    ...(options.adapters === undefined ? {} : { adapters: options.adapters }),
    screenshotMaxSide: 1280,
    sleep: async (ms) => {
      sleeps.push(ms);
      time += ms;
      await sleepHook?.();
    },
    now: () => new Date(time),
  });
  const agent = hub.openSession(createSession("session-1"), "claude-code");
  return {
    hub,
    agent,
    events,
    inputs,
    order,
    wakes,
    sleeps,
    size,
    readCount: () => reads,
    runAdb,
    setPower: (value: string) => {
      power = value;
    },
    setDevices: (value: string) => {
      devices = value;
      return hub.listDevices();
    },
    setSleepHook: (hook: (() => Promise<void> | void) | undefined) => {
      sleepHook = hook;
    },
    advance: (ms: number) => {
      time += ms;
    },
  };
}

function downs(inputs: readonly ScreenInput[]): ScreenInput[] {
  return inputs.filter((input) => input.kind === "touch" && input.action === "down");
}

describe("phones on the Android driver", () => {
  it("wakes a sleeping phone before reading and tapping, by number and by selector", async () => {
    const fixture = setup({ power: ASLEEP, reader: true });
    await fixture.hub.uiTree(fixture.agent, "SERIAL1");
    fixture.order.length = 0;
    await fixture.hub.tapElement(fixture.agent, "SERIAL1", 1);
    expect(fixture.order).toEqual(["wake", "read", "input"]);

    fixture.order.length = 0;
    await fixture.hub.tapElementBySelector(fixture.agent, "SERIAL1", { text: "Sign in" });
    expect(fixture.order).toEqual(["wake", "read", "input"]);
  });

  it("reads the screen once for a harmless tap_element", async () => {
    const fixture = setup({ reader: true });
    await fixture.hub.uiTree(fixture.agent, "SERIAL1");
    const before = fixture.readCount();
    await fixture.hub.tapElement(fixture.agent, "SERIAL1", 1);
    expect(fixture.readCount() - before).toBe(1);

    const bySelector = fixture.readCount();
    await fixture.hub.tapElementBySelector(fixture.agent, "SERIAL1", { text: "Sign in" });
    expect(fixture.readCount() - bySelector).toBe(1);
  });

  it("still refuses after a question when the button changed", async () => {
    const fixture = setup({
      size: { width: 1000, height: 2000 },
      reader: true,
      xml: screenWith("Buy now"),
      onTapPrompt: () => screenWith("Buy 10 now"),
    });
    await expect(
      fixture.hub.tapElementBySelector(fixture.agent, "SERIAL1", { text: "Buy now" }),
    ).rejects.toThrow(/screen changed before that\. Nothing was tapped/);
    expect(downs(fixture.inputs)).toEqual([]);
  });

  it("does not wake or call adb for the user's own typing in the window", async () => {
    const fixture = setup({ power: ASLEEP });
    fixture.advance(3_000);
    fixture.runAdb.mockClear();
    const outcome = await fixture.hub.broadcastInputAsUser([{ serial: "SERIAL1" }], { kind: "text", text: "hello" });
    expect(outcome.results[0]?.ok).toBe(true);
    expect(fixture.inputs).toContainEqual({ kind: "text", text: "hello" });
    expect(fixture.wakes).toEqual([]);
    expect(fixture.runAdb).not.toHaveBeenCalled();
  });

  it("does not check power in the middle of adapter moves after two seconds", async () => {
    const files = new Map<string, string>();
    const adapters = new AdapterStore({
      list: () => [...files.keys()],
      read: (name) => files.get(name),
      write: (name, content) => {
        files.set(name, content);
      },
      remove: (name) => {
        files.delete(name);
      },
    });
    adapters.save({
      package: "com.example",
      name: "Example",
      points: { left: [0.2, 0.5], right: [0.8, 0.5] },
      screens: {
        home: {
          when: [{ element: { text: "Sign in" } }],
          actions: {
            go: {
              do: [
                { wait: 2500 },
                { tap: { element: { text: "Sign in" } } },
                { hold: "left", ms: 100 },
                { swipe: { from: "left", to: "right", ms: 100 } },
                { type: "hello" },
                { key: "back" },
              ],
            },
          },
        },
      },
    });
    const fixture = setup({ reader: true, adapters });
    const outcome = await fixture.hub.doActions(fixture.agent, "SERIAL1", [{ do: "go" }], 8000);
    expect(outcome.moves[0]?.ok).toBe(true);
    const powerChecks = fixture.runAdb.mock.calls.filter(([args]) => args.includes("power")).length;
    expect(powerChecks).toBe(0);
    expect(fixture.inputs.filter((input) => input.kind === "touch" && input.action === "down")).toHaveLength(3);
    expect(fixture.inputs).toContainEqual({ kind: "text", text: "hello" });
    expect(fixture.inputs).toContainEqual({ kind: "key", keycode: 4, ctrl: false });
  });

  it("does not check power in the middle of adapter rules after two seconds", async () => {
    const files = new Map<string, string>();
    const adapters = new AdapterStore({
      list: () => [...files.keys()],
      read: (name) => files.get(name),
      write: (name, content) => {
        files.set(name, content);
      },
      remove: (name) => {
        files.delete(name);
      },
    });
    adapters.save({
      package: "com.example",
      name: "Example",
      screens: {
        home: {
          when: [{ element: { text: "Sign in" } }],
          values: { title: { read: "element", element: { text: "Sign in" } } },
          actions: { go: { do: [{ tap: { element: { text: "Sign in" } } }] } },
        },
      },
      rules: [{ when: 'title == "Sign in"', do: "go", atMostEveryMs: 1000 }],
    });
    let acted: (() => void) | undefined;
    const touched = new Promise<void>((resolve) => {
      acted = resolve;
    });
    const fixture = setup({
      reader: true,
      adapters,
      onInput: (input) => {
        if (input.kind === "touch" && input.action === "down") acted?.();
      },
    });
    fixture.advance(3_000);
    await fixture.hub.setRules(fixture.agent, "SERIAL1", { on: true, seconds: 10 });
    await touched;
    fixture.hub.stopRules("SERIAL1", "main");
    const powerChecks = fixture.runAdb.mock.calls.filter(([args]) => args.includes("power")).length;
    expect(powerChecks).toBe(0);
  });

  it("closes all sessions on close, on disconnect and lifts a finger that is down", async () => {
    const closed = setup();
    closed.setSleepHook(() => {
      closed.hub.closeAll();
    });
    await expect(closed.hub.longPress(closed.agent, "SERIAL1", { x: 288, y: 640 }, 1000)).rejects.toThrow("Stopped.");
    expect(
      closed.inputs
        .filter((input) => input.kind === "touch")
        .map((input) => (input.kind === "touch" ? input.action : "")),
    ).toEqual(["down", "up"]);

    const disconnected = setup();
    disconnected.setSleepHook(async () => {
      await disconnected.setDevices("List of devices attached\n");
    });
    await expect(disconnected.hub.longPress(disconnected.agent, "SERIAL1", { x: 288, y: 640 }, 1000)).rejects.toThrow("Stopped.");
    expect(
      disconnected.inputs
        .filter((input) => input.kind === "touch")
        .map((input) => (input.kind === "touch" ? input.action : "")),
    ).toEqual(["down", "up"]);
  });
});
