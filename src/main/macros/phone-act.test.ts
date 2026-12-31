import { describe, expect, it } from "vitest";
import type { PhoneActAction } from "../../shared/actions/schemas.js";
import type { NormalizedPoint } from "../../shared/macros.js";
import { MacroStepError, type MacroDevice, type MacroElement, type MacroLook, type MacroSpecialStep } from "./device.js";
import { runPhoneAct } from "./phone-act.js";

function setup(options: { readonly failFill?: boolean; readonly fillError?: MacroStepError } = {}) {
  const calls: string[] = [];
  const element: MacroElement = {
    ref: 1,
    role: "button",
    name: "Go",
    text: "Go",
    desc: "",
    resourceId: "com.example:id/go",
    className: "android.widget.Button",
    at: { x: 0.5, y: 0.5 },
  };
  const device: MacroDevice = {
    kind: "phone",
    name: "Pixel 8",
    async look(): Promise<MacroLook> {
      calls.push("look");
      return {
        state: "1",
        elements: [element],
        text: "Go",
        listed: [{ text: "Go", desc: "", id: "com.example:id/go", class: "android.widget.Button", center: { x: 288, y: 640 } }],
        shot: { width: 576, height: 1280 },
      };
    },
    async click(_look, item, how): Promise<void> {
      calls.push(`click:${item.name}:${how ?? "plain"}`);
    },
    async fill(_look, item, text): Promise<void> {
      calls.push(`fill:${item.name}:${text}`);
      if (options.fillError !== undefined) throw options.fillError;
      if (options.failFill === true) {
        throw new MacroStepError("The connection dropped during this, so it may or may not have worked.", "maybe");
      }
    },
    async select(): Promise<void> {
      calls.push("select");
    },
    async press(key): Promise<void> {
      calls.push(`press:${key}`);
    },
    async scroll(direction, amount, _signal, at): Promise<void> {
      calls.push(`scroll:${direction}:${amount}:${at === undefined ? "centre" : "element"}`);
    },
    async open(what): Promise<void> {
      calls.push(`open:${what}`);
    },
    async special(step: MacroSpecialStep): Promise<void> {
      calls.push(`special:${step.kind}`);
    },
    touch: {
      async tap(point: NormalizedPoint, how): Promise<void> {
        calls.push(`tap:${point.x}:${how ?? "plain"}`);
      },
      async swipe(): Promise<void> {
        calls.push("swipe");
      },
      async type(text): Promise<void> {
        calls.push(`type:${text}`);
      },
      async key(key): Promise<void> {
        calls.push(`key:${key}`);
      },
      async game(): Promise<void> {
        calls.push("game");
      },
      size: () => ({ width: 1080, height: 2400 }),
    },
    check(): void {
      calls.push("check");
    },
  };
  return { device, calls };
}

describe("phone_act runner", () => {
  it("runs actions in order and stops at the first failure", async () => {
    const { device, calls } = setup();
    const actions: readonly PhoneActAction[] = [
      { do: "click", element: "Go", how: "long" },
      { do: "fill", element: 1, text: "Ada" },
      { do: "type", text: "more" },
      { do: "press", key: "Back" },
      { do: "scroll", element: 1, direction: "down" },
      { do: "open", what: "Notes" },
      { do: "wait_for", text: "Go", timeoutMs: 100 },
    ];
    const result = await runPhoneAct(device, actions, {
      listed: [{ text: "Go", desc: "", id: "com.example:id/go", class: "android.widget.Button", center: { x: 288, y: 640 } }],
      now: () => 0,
      sleep: async () => undefined,
    });
    expect(result.steps.map((step) => step.outcome)).toEqual(["done", "done", "done", "done", "done", "done", "done"]);
    expect(result.notRun).toBe(0);
    expect(calls).toContain("click:Go:long");
    expect(calls).toContain("fill:Go:Ada");
    expect(calls).toContain("type:more");
    expect(calls).toContain("press:back");
    expect(calls).toContain("scroll:down:1:element");
    expect(calls).toContain("open:Notes");
  });

  it("never repeats a step whose result is unknown and does not run later steps", async () => {
    const { device, calls } = setup({ failFill: true });
    const result = await runPhoneAct(
      device,
      [
        { do: "fill", element: 1, text: "secret" },
        { do: "press", key: "enter" },
      ],
      {
        listed: [{ text: "Go", desc: "", id: "com.example:id/go", class: "android.widget.Button", center: { x: 288, y: 640 } }],
        now: () => 0,
        sleep: async () => undefined,
      },
    );
    expect(calls.filter((call) => call.startsWith("fill:"))).toHaveLength(1);
    expect(calls).not.toContain("press:enter");
    expect(result.notRun).toBe(1);
    expect(result.steps).toEqual([
      expect.objectContaining({ do: "fill", outcome: "unknown", message: expect.stringContaining("may or may not") }),
    ]);
  });

  it("uses error fields for outcomes, not the words of the message", async () => {
    const attempt = async (fillError: MacroStepError) => {
      const { device } = setup({ fillError });
      const result = await runPhoneAct(device, [{ do: "fill", element: 1, text: "x" }], {
        listed: [{ text: "Go", desc: "", id: "com.example:id/go", class: "android.widget.Button", center: { x: 288, y: 640 } }],
        now: () => 0,
        sleep: async () => undefined,
      });
      return result.steps[0];
    };
    expect(await attempt(new MacroStepError("It may or may not have worked.", false, false, "failed"))).toMatchObject({
      outcome: "failed",
      message: "It may or may not have worked.",
    });
    expect(await attempt(new MacroStepError("The screen moved on.", false, false, "stale"))).toMatchObject({
      outcome: "stale",
    });
    expect(await attempt(new MacroStepError("Everything stopped.", false, true, "held"))).toMatchObject({
      outcome: "held",
    });
    expect(await attempt(new MacroStepError("The wire broke.", "maybe", false, "failed"))).toMatchObject({
      outcome: "unknown",
    });
  });

  it("stops before a step whose element number is gone and never taps something else", async () => {
    const { device, calls } = setup();
    const result = await runPhoneAct(
      device,
      [
        { do: "click", element: 1 },
        { do: "click", element: 2 },
      ],
      {
        listed: [
          { text: "Go", desc: "", id: "com.example:id/go", class: "android.widget.Button", center: { x: 288, y: 640 } },
          { text: "Elsewhere", desc: "", id: "com.example:id/else", class: "android.widget.Button", center: { x: 10, y: 10 } },
        ],
        now: () => 0,
        sleep: async () => undefined,
      },
    );
    expect(calls.filter((call) => call.startsWith("click:"))).toEqual(["click:Go:plain"]);
    expect(result.steps[1]).toMatchObject({ outcome: "stale", message: expect.stringContaining("no longer on the screen") });
    expect(result.notRun).toBe(0);
  });
});
