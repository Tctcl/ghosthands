import { describe, expect, it } from "vitest";
import { parseUiDump } from "../ui-tree.js";
import { MacroStepError, type MacroSpecialStep } from "./device.js";
import { createPhoneDevice, type PhoneMacroBridge } from "./phone-device.js";

const DUMP = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0">
<node index="0" text="Sign in" resource-id="com.example:id/login" class="android.widget.Button" package="com.example" content-desc="" clickable="true" enabled="true" focused="false" scrollable="false" bounds="[100,1100][980,1300]" />
<node index="1" text="" resource-id="" class="android.widget.ImageButton" package="com.example" content-desc="Settings" clickable="true" enabled="true" focused="false" scrollable="false" bounds="[960,80][1060,180]" />
<node index="2" text="Hidden" resource-id="com.example:id/hidden" class="android.widget.Button" package="com.example" content-desc="" visible-to-user="false" clickable="true" enabled="true" focused="false" scrollable="false" bounds="[100,100][900,200]" />
</node></hierarchy>`;

function setup() {
  const calls: string[] = [];
  const specials: MacroSpecialStep[] = [];
  const bridge: PhoneMacroBridge = {
    serial: "SERIAL1",
    display: "main",
    name: "Pixel 8",
    check: () => {
      calls.push("check");
    },
    readScreen: async () => ({
      nodes: parseUiDump(DUMP),
      size: { width: 1080, height: 2400 },
    }),
    size: () => ({ width: 1080, height: 2400 }),
    tap: async (point, how) => {
      calls.push(`tap:${point.x.toFixed(4)},${point.y.toFixed(4)}:${how ?? "plain"}`);
    },
    swipe: async (from, to, durationMs) => {
      calls.push(`swipe:${durationMs}`);
    },
    type: async (text) => {
      calls.push(`type:${text}`);
    },
    clear: async () => {
      calls.push("clear");
    },
    press: async (key, modifiers) => {
      calls.push(`press:${key}:${modifiers?.alt === true ? "alt" : ""}`);
    },
    scroll: async (direction, amount) => {
      calls.push(`scroll:${direction}:${amount}`);
    },
    open: async (what) => {
      calls.push(`open:${what}`);
    },
    speak: async (text) => {
      calls.push(`speak:${text}`);
    },
    playGame: async (packageName) => {
      calls.push(`game:${packageName}`);
    },
    helper: async (step) => {
      specials.push(step);
      calls.push(`helper:${step.do}`);
    },
    goal: async (step) => {
      specials.push(step);
      calls.push(`goal:${step.goal}`);
    },
    goTo: async (step) => {
      specials.push(step);
      calls.push(`go_to:${step.place}`);
    },
    photo: async (step) => {
      specials.push(step);
      calls.push(`photo:${step.camera}:${step.lens ?? ""}`);
    },
  };
  return { device: createPhoneDevice(bridge), calls, specials };
}

describe("phone macro device", () => {
  it("lists visible elements with the role, name and old selector fields", async () => {
    const { device } = setup();
    const look = await device.look(new AbortController().signal);
    expect(look.elements.map(({ role, name, text, desc, resourceId }) => ({ role, name, text, desc, resourceId }))).toEqual([
      {
        role: "button",
        name: "Sign in",
        text: "Sign in",
        desc: "",
        resourceId: "com.example:id/login",
      },
      {
        role: "button",
        name: "Settings",
        text: "",
        desc: "Settings",
        resourceId: "",
      },
    ]);
    expect(look.text).toContain("Sign in");
    expect(look.text).toContain("Settings");
    expect(look.text).not.toContain("Hidden");
    expect(device.touch?.size()).toEqual({ width: 1080, height: 2400 });
  });

  it("clicks the element's centre, fills by clearing and typing, and rejects a stale look", async () => {
    const { device, calls } = setup();
    const signal = new AbortController().signal;
    const first = await device.look(signal);
    const element = first.elements[0];
    expect(element).toBeDefined();
    if (element === undefined) return;
    await device.click(first, element, "long", signal);
    expect(calls).toContain("tap:0.5000,0.5000:long");
    await device.fill(first, element, "Ada", signal);
    expect(calls.slice(-3)).toEqual(["tap:0.5000,0.5000:plain", "clear", "type:Ada"]);
    await device.look(signal);
    await expect(device.click(first, element, undefined, signal)).rejects.toMatchObject({ message: expect.stringMatching(/changed/) });
  });

  it("maps press names, scroll, open and special steps to the bridge", async () => {
    const { device, calls } = setup();
    const signal = new AbortController().signal;
    await device.press("enter", signal);
    await device.press("backspace", signal);
    await expect(device.press("volume", signal)).rejects.toBeInstanceOf(MacroStepError);
    await device.scroll("down", 2, signal);
    await device.open("Notes", signal);
    await device.special({ kind: "voice", text: "Hey Google" }, signal);
    await device.special({ kind: "helper", do: "play e4", when: "white" }, signal);
    await device.special({ kind: "goal", goal: "open settings", doneWhen: "Settings" }, signal);
    await device.special({ kind: "go_to", place: "Chat" }, signal);
    await device.special({ kind: "photo", camera: "front", lens: "5x" }, signal);
    expect(calls).toEqual([
      "press:enter:",
      "press:backspace:",
      "scroll:down:2",
      "open:Notes",
      "speak:Hey Google",
      "helper:play e4",
      "goal:open settings",
      "go_to:Chat",
      "photo:front:5x",
    ]);
  });

  it("throws a MacroStepError with stops when the bridge check reports a pause", () => {
    const { device } = setup();
    const paused = createPhoneDevice({
      ...({
        serial: "SERIAL1",
        display: "main",
        name: "Pixel 8",
        check: () => {
          throw new Error("The user paused all agents in Ghosthands. Wait until they resume.");
        },
        readScreen: async () => ({ nodes: [], size: { width: 1, height: 1 } }),
        size: () => undefined,
        tap: async () => undefined,
        swipe: async () => undefined,
        type: async () => undefined,
        clear: async () => undefined,
        press: async () => undefined,
        scroll: async () => undefined,
        open: async () => undefined,
        speak: async () => undefined,
        playGame: async () => undefined,
        helper: async () => undefined,
        goal: async () => undefined,
        goTo: async () => undefined,
        photo: async () => undefined,
      } satisfies PhoneMacroBridge),
    });
    expect(() => device.check()).not.toThrow();
    expect(() => paused.check()).toThrow(MacroStepError);
    let caught: unknown;
    try {
      paused.check();
    } catch (error) {
      caught = error;
    }
    expect(caught).toMatchObject({ stops: true });
  });
});
