import { describe, expect, it } from "vitest";
import {
  macroSchema,
  type Macro,
  type MacroDeviceSlot,
  type MacroKey,
  type MacroKeyModifiers,
  type MacroStep,
  type NormalizedPoint,
} from "../../shared/macros.js";
import { MacroStepError, type MacroDevice, type MacroElement, type MacroLook, type MacroSpecialStep } from "./device.js";
import { MacroRunner } from "./runner.js";

function macro(id: string, name: string, steps: MacroStep[], devices?: readonly MacroDeviceSlot[]): Macro {
  return macroSchema.parse({
    id,
    name,
    createdBy: "user",
    ...(devices === undefined ? {} : { devices }),
    steps,
  });
}

function element(ref: number, role: string, name: string): MacroElement {
  return {
    ref,
    role,
    name,
    text: name,
    at: { x: 0.5, y: 0.5 },
  };
}

type FakeDevice = MacroDevice & {
  setElements: (elements: readonly MacroElement[]) => void;
  setText: (value: string) => void;
  setOnLook: (fn: ((count: number) => readonly MacroElement[] | undefined) | undefined) => void;
  setOnFill: (fn: ((text: string, signal: AbortSignal) => Promise<void>) | undefined) => void;
  setOnTap: (fn: ((signal: AbortSignal) => Promise<void>) | undefined) => void;
};

function fakeDevice(kind: "phone" | "browser" | "desktop", calls: string[], name = "Device"): FakeDevice {
  let lookCount = 0;
  let nextElements: readonly MacroElement[] = [];
  let text = "";
  let onLook: ((count: number) => readonly MacroElement[] | undefined) | undefined;
  let onFill: ((text: string, signal: AbortSignal) => Promise<void>) | undefined;
  let onTap: ((signal: AbortSignal) => Promise<void>) | undefined;
  const device: FakeDevice = {
    kind,
    name,
    setElements: (elements) => {
      nextElements = elements;
    },
    setText: (value) => {
      text = value;
    },
    setOnLook: (fn) => {
      onLook = fn;
    },
    setOnFill: (fn) => {
      onFill = fn;
    },
    setOnTap: (fn) => {
      onTap = fn;
    },
    async look(_signal: AbortSignal): Promise<MacroLook> {
      lookCount += 1;
      calls.push(`${name}:look`);
      const supplied = onLook?.(lookCount);
      return { state: String(lookCount), elements: supplied ?? nextElements, text };
    },
    async click(_look, item, how): Promise<void> {
      calls.push(`${name}:click:${item.name}:${how ?? "plain"}`);
      if (onTap !== undefined) await onTap(new AbortController().signal);
    },
    async fill(_look, item, value, signal): Promise<void> {
      calls.push(`${name}:fill:${item.name}:${value}`);
      if (onFill !== undefined) await onFill(value, signal);
    },
    async select(_look, item, option): Promise<void> {
      calls.push(`${name}:select:${item.name}:${option}`);
    },
    async press(key, _signal): Promise<void> {
      calls.push(`${name}:press:${key}`);
    },
    async scroll(direction, amount): Promise<void> {
      calls.push(`${name}:scroll:${direction}:${amount}`);
    },
    async open(what): Promise<void> {
      calls.push(`${name}:open:${what}`);
    },
    async special(step: MacroSpecialStep): Promise<void> {
      calls.push(`${name}:special:${step.kind}`);
    },
    check(): void {
      calls.push(`${name}:check`);
    },
    touch: {
      async tap(point: NormalizedPoint, how): Promise<void> {
        calls.push(`${name}:tap:${point.x}:${point.y}:${how ?? "plain"}`);
        if (onTap !== undefined) await onTap(new AbortController().signal);
      },
      async swipe(from, to, durationMs): Promise<void> {
        calls.push(`${name}:swipe:${durationMs}`);
      },
      async type(value): Promise<void> {
        calls.push(`${name}:type:${value}`);
      },
      async key(key: MacroKey, modifiers: MacroKeyModifiers | undefined): Promise<void> {
        calls.push(`${name}:key:${key}:${modifiers?.alt === true ? "alt" : ""}`);
      },
      async game(packageName): Promise<void> {
        calls.push(`${name}:game:${packageName}`);
      },
      size: () => ({ width: 1080, height: 2400 }),
    },
  };
  return device;
}

describe("MacroRunner on devices", () => {
  it("runs each step on the slot named by on", async () => {
    const calls: string[] = [];
    const phone = fakeDevice("phone", calls, "phone");
    const browser = fakeDevice("browser", calls, "browser");
    const both = macro(
      "m1",
      "Both",
      [
        { kind: "tap", target: { role: "button", name: "Go" } },
        { kind: "tap", on: "shop", target: { role: "button", name: "Go" } },
      ],
      [{ id: "phone", kind: "phone" }, { id: "shop", kind: "browser" }],
    );
    phone.setElements([element(1, "button", "Go")]);
    browser.setElements([element(1, "button", "Go")]);
    const result = await new MacroRunner({ phone, shop: browser }).run(both);
    expect(result.completed).toBe(true);
    expect(calls).toContain("phone:click:Go:plain");
    expect(calls).toContain("browser:click:Go:plain");
  });

  it("matches name without regard to case and extra spaces, and role exactly", async () => {
    const calls: string[] = [];
    const browser = fakeDevice("browser", calls, "browser");
    browser.setElements([element(1, "button", "Pay  Now"), element(2, "link", "Pay Now")]);
    const result = await new MacroRunner({ shop: browser }).run(
      macro(
        "m1",
        "Pay",
        [{ kind: "tap", target: { role: "link", name: "pay now" } }],
        [{ id: "shop", kind: "browser" }],
      ),
    );
    expect(result.completed).toBe(true);
    expect(calls).toEqual([
      "browser:check",
      "browser:check",
      "browser:look",
      "browser:click:Pay Now:plain",
    ]);
  });

  it("prefers a pressable element when only a name is given", async () => {
    const calls: string[] = [];
    const browser = fakeDevice("browser", calls, "browser");
    browser.setElements([element(1, "heading", "Search"), element(2, "button", "Search"), element(3, "text", "Search")]);
    const result = await new MacroRunner({ shop: browser }).run(
      macro("m1", "Search", [{ kind: "tap", target: { name: "Search" } }], [{ id: "shop", kind: "browser" }]),
    );
    expect(result.completed).toBe(true);
    expect(calls).toContain("browser:click:Search:plain");
  });

  it("fails with a clear message when several things have the same name", async () => {
    const calls: string[] = [];
    const browser = fakeDevice("browser", calls, "browser");
    browser.setElements([element(1, "button", "Delete"), element(2, "button", "Delete"), element(3, "button", "Delete")]);
    const result = await new MacroRunner({ shop: browser }).run(
      macro("m1", "Delete", [{ kind: "tap", target: { name: "Delete" } }], [{ id: "shop", kind: "browser" }]),
    );
    expect(result.completed).toBe(false);
    expect(result.failedStep?.error).toBe('There are 3 things named "Delete". Add the role, or pick another name.');
  });

  it("waits for click, fill and select targets, looking at most every 200 ms", async () => {
    const calls: string[] = [];
    let time = 0;
    const browser = fakeDevice("browser", calls, "browser");
    browser.setOnLook((count) => (count < 3 ? [] : [element(1, "textbox", "Name"), element(2, "combobox", "Country")]));
    const runner = new MacroRunner(
      { shop: browser },
      { now: () => time, sleep: async (ms) => void (time += ms) },
    );
    const result = await runner.run(
      macro(
        "m1",
        "Form",
        [
          { kind: "fill", target: { role: "textbox", name: "Name" }, text: "Ada" },
          { kind: "select", target: { role: "combobox", name: "Country" }, option: "UK" },
        ],
        [{ id: "shop", kind: "browser" }],
      ),
    );
    expect(result.completed).toBe(true);
    expect(calls).toContain("browser:fill:Name:Ada");
    expect(calls).toContain("browser:select:Country:UK");
    expect(time).toBeGreaterThan(0);
    expect(time).toBeLessThanOrEqual(1000);
  });

  it("fails after timeoutMs when the target never appears", async () => {
    const calls: string[] = [];
    let time = 0;
    const browser = fakeDevice("browser", calls, "browser");
    browser.setOnLook(() => []);
    const runner = new MacroRunner(
      { shop: browser },
      { now: () => time, sleep: async (ms) => void (time += ms) },
    );
    const result = await runner.run(
      macro(
        "m1",
        "Missing",
        [{ kind: "tap", target: { role: "button", name: "Nothing" }, timeoutMs: 600 }],
        [{ id: "shop", kind: "browser" }],
      ),
    );
    expect(result.completed).toBe(false);
    expect(result.failedStep?.error).toMatch(/No element matching/);
    expect(calls.filter((call) => call === "browser:look").length).toBe(4);
    expect(time).toBeGreaterThanOrEqual(600);
  });

  it("never repeats a step that may have been sent, and retries when nothing was sent", async () => {
    const calls: string[] = [];
    const phone = fakeDevice("phone", calls, "phone");
    let attempts = 0;
    phone.setOnTap(async () => {
      attempts += 1;
      if (attempts === 1) throw new MacroStepError("The connection dropped, so it may or may not have worked.", "maybe");
    });
    const sent = await new MacroRunner({ phone }).run(
      macro("m1", "Once", [{ kind: "tap", position: { x: 0.5, y: 0.5 }, retries: 3 }]),
    );
    expect(sent.completed).toBe(false);
    expect(attempts).toBe(1);

    const retryCalls: string[] = [];
    const retryPhone = fakeDevice("phone", retryCalls, "phone");
    let retryAttempts = 0;
    retryPhone.setOnTap(async () => {
      retryAttempts += 1;
      if (retryAttempts < 3) throw new MacroStepError("Nothing was sent.", false);
    });
    const retried = await new MacroRunner(
      { phone: retryPhone },
      { sleep: async () => undefined },
    ).run(macro("m2", "Retry", [{ kind: "tap", position: { x: 0.5, y: 0.5 }, retries: 2 }]));
    expect(retried.completed).toBe(true);
    expect(retryAttempts).toBe(3);
  });

  it("aborts the signal on timeout and waits for the device call to end before retrying", async () => {
    const calls: string[] = [];
    const browser = fakeDevice("browser", calls, "browser");
    browser.setElements([element(1, "textbox", "Name")]);
    let attempts = 0;
    let active = 0;
    let maxActive = 0;
    browser.setOnFill(async (_text, signal) => {
      attempts += 1;
      const attempt = attempts;
      active += 1;
      maxActive = Math.max(maxActive, active);
      calls.push(`start ${attempt}`);
      if (attempt === 1) {
        await new Promise<void>((resolve) => {
          signal.addEventListener("abort", () => {
            calls.push(`aborted ${attempt}`);
            setTimeout(() => {
              calls.push(`ended ${attempt}`);
              active -= 1;
              resolve();
            }, 20);
          });
        });
        return;
      }
      calls.push(`done ${attempt}`);
      active -= 1;
    });
    const result = await new MacroRunner({ shop: browser }).run(
      macro(
        "m1",
        "Fill",
        [{ kind: "fill", target: { role: "textbox", name: "Name" }, text: "Ada", timeoutMs: 20, retries: 1 }],
        [{ id: "shop", kind: "browser" }],
      ),
    );
    expect(result.completed).toBe(true);
    expect(maxActive).toBe(1);
    expect(calls.indexOf("ended 1")).toBeLessThan(calls.indexOf("start 2"));
  });

  it("ends the run with a stopped error when a step says the whole run stops", async () => {
    const calls: string[] = [];
    const phone = fakeDevice("phone", calls, "phone");
    phone.setOnTap(async () => {
      throw new MacroStepError("The user said no.", false, true);
    });
    await expect(new MacroRunner({ phone }).run(macro("m1", "Stop", [{ kind: "tap", position: { x: 0.5, y: 0.5 } }]))).rejects.toMatchObject({
      stops: true,
    });
  });

  it("runs nested macros on the same devices by slot id, then by kind", async () => {
    const calls: string[] = [];
    const phone = fakeDevice("phone", calls, "phone");
    const browser = fakeDevice("browser", calls, "browser");
    browser.setElements([element(1, "button", "Go")]);
    const inner = macro(
      "inner",
      "Inner",
      [{ kind: "tap", on: "other", target: { role: "button", name: "Go" } }],
      [{ id: "other", kind: "browser" }],
    );
    const outer = macro(
      "outer",
      "Outer",
      [{ kind: "macro", macro: "Inner" }],
      [{ id: "phone", kind: "phone" }, { id: "shop", kind: "browser" }],
    );
    const runner = new MacroRunner({ phone, shop: browser }, { macros: (ref) => (ref === "Inner" ? inner : undefined) });
    const result = await runner.run(outer);
    expect(result.completed).toBe(true);
    expect(calls).toContain("browser:click:Go:plain");
  });

  it("fails before the first step when a nested macro has a missing blank", async () => {
    const calls: string[] = [];
    const phone = fakeDevice("phone", calls, "phone");
    const inner = macro("inner", "Inner", [{ kind: "type", text: "{{city}}" }]);
    const outer = macro("outer", "Outer", [
      { kind: "tap", position: { x: 0.5, y: 0.5 } },
      { kind: "macro", macro: "Inner" },
    ]);
    const runner = new MacroRunner({ phone }, { macros: (ref) => (ref === "Inner" ? inner : undefined) });
    await expect(runner.run(outer)).rejects.toThrow("Missing parameter city. Pass city in params.");
    expect(calls).toEqual([]);
  });

  it("refuses a macro that is already running in the chain and more than three deep", async () => {
    const calls: string[] = [];
    const phone = fakeDevice("phone", calls, "phone");
    const self = macro("self", "Self", [{ kind: "macro", macro: "Self" }]);
    const looped = await new MacroRunner({ phone }, { macros: (ref) => (ref === "Self" ? self : undefined) }).run(self);
    expect(looped.completed).toBe(false);
    expect(looped.failedStep?.error).toMatch(/already running/);

    const macros = new Map<string, Macro>();
    macros.set("d", macro("d", "D", [{ kind: "macro", macro: "e" }]));
    macros.set("e", macro("e", "E", [{ kind: "tap", position: { x: 0.5, y: 0.5 } }]));
    macros.set("c", macro("c", "C", [{ kind: "macro", macro: "d" }]));
    macros.set("b", macro("b", "B", [{ kind: "macro", macro: "c" }]));
    macros.set("a", macro("a", "A", [{ kind: "macro", macro: "b" }]));
    const result = await new MacroRunner({ phone }, { macros: (ref) => macros.get(ref.toLowerCase()) }).run(
      macros.get("a") as Macro,
    );
    expect(result.completed).toBe(false);
    expect(result.failedStep?.error).toMatch(/3 deep/);
  });

  it("checks blanks in fill, select and open before the first step and names all missing ones", async () => {
    const calls: string[] = [];
    const browser = fakeDevice("browser", calls, "browser");
    browser.setElements([element(1, "textbox", "Name"), element(2, "combobox", "Country")]);
    const runner = new MacroRunner({ shop: browser });
    const steps: MacroStep[] = [
      { kind: "open", what: "https://example.com/{{city}}" },
      { kind: "fill", target: { role: "textbox", name: "Name" }, text: "{{name}}" },
      { kind: "select", target: { role: "combobox", name: "Country" }, option: "{{country}}" },
    ];
    const testMacro = macro("m1", "Blanks", steps, [{ id: "shop", kind: "browser" }]);
    await expect(runner.run(testMacro, {})).rejects.toThrow("Missing parameters city, name, country. Pass them in params.");
    expect(calls).toEqual([]);
  });

  it("supports all new step kinds through their device methods", async () => {
    const calls: string[] = [];
    const phone = fakeDevice("phone", calls, "phone");
    const browser = fakeDevice("browser", calls, "browser");
    browser.setElements([element(1, "textbox", "Name")]);
    const result = await new MacroRunner({ phone, shop: browser }).run(
      macro(
        "m1",
        "All",
        [
          { kind: "press", key: "enter", on: "phone" },
          { kind: "scroll", direction: "down", amount: 2, on: "phone" },
          { kind: "open", what: "https://example.com", on: "shop" },
          { kind: "open", what: "com.example.app", on: "phone" },
          { kind: "helper", do: "play e4", on: "phone" },
          { kind: "goal", goal: "open settings", doneWhen: "Settings", on: "phone" },
          { kind: "go_to", place: "Chat", on: "phone" },
          { kind: "photo", camera: "front", lens: "5x", on: "phone" },
          { kind: "fill", target: { role: "textbox", name: "Name" }, text: "Ada", on: "shop" },
        ],
        [{ id: "phone", kind: "phone" }, { id: "shop", kind: "browser" }],
      ),
    );
    expect(result).toMatchObject({ completed: true, stepsRun: 9, totalSteps: 9 });
    expect(calls).toContain("phone:press:enter");
    expect(calls).toContain("phone:scroll:down:2");
    expect(calls).toContain("phone:open:com.example.app");
    expect(calls).toContain("browser:open:https://example.com");
    expect(calls).toContain("phone:special:helper");
    expect(calls).toContain("phone:special:goal");
    expect(calls).toContain("phone:special:go_to");
    expect(calls).toContain("phone:special:photo");
    expect(calls).toContain("browser:fill:Name:Ada");
  });
});
