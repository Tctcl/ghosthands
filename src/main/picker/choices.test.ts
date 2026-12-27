import { describe, expect, it } from "vitest";
import type { UiNode } from "../ui-tree.js";
import { buildChoices, choiceKey, MAX_CHOICES, screenTexts } from "./choices.js";

const APP = "com.example.app";

function node(text: string, top: number, more: Partial<UiNode> = {}): UiNode {
  return {
    text,
    description: "",
    resourceId: "",
    className: "android.widget.TextView",
    packageName: APP,
    clickable: false,
    scrollable: false,
    focused: false,
    checked: undefined,
    enabled: true,
    visibleToUser: true,
    bounds: { left: 0, top, right: 1000, bottom: top + 80 },
    ...more,
  };
}

function bounds(left: number, top: number, right: number, bottom: number) {
  return { left, top, right, bottom };
}

describe("buildChoices", () => {
  it("numbers taps from top to bottom with kind and checked state", () => {
    const nodes = [
      node("Dark theme", 300, { clickable: true, className: "android.widget.Switch", checked: false }),
      node("Battery", 100, { clickable: true, className: "android.widget.Button" }),
      node("Wi-Fi", 500, { clickable: true, className: "android.widget.Switch", checked: true }),
    ];
    const choices = buildChoices(nodes);
    expect(choices.map((choice) => choice.number)).toEqual(choices.map((_, index) => index + 1));
    expect(choices.filter((choice) => choice.action.kind === "tap").map((choice) => choice.text)).toEqual([
      "tap Battery (Button)",
      "tap Dark theme (Switch, unchecked)",
      "tap Wi-Fi (Switch, checked)",
    ]);
    expect(choices.at(-5)?.text).toBe("scroll down");
    expect(choices.at(-1)?.text).toBe("stuck");
    expect(choices.filter((choice) => choice.action.kind === "tap")[0]).toMatchObject({
      action: { kind: "tap", target: { label: "Battery", center: { x: 500, y: 140 } } },
    });
  });

  it("shows the second line of a row, but not what is in a field or a button of its own", () => {
    const nodes = [
      node("", 100, { clickable: true, className: "android.widget.LinearLayout", bounds: bounds(0, 100, 1000, 400) }),
      node("scan.pdf", 110),
      node("Dr. Weber - Blood test", 200),
      node("my draft", 300, { className: "android.widget.EditText", bounds: bounds(0, 300, 400, 380) }),
      node("Share", 300, { clickable: true, className: "android.widget.Button", bounds: bounds(600, 300, 900, 380) }),
      node("Settings", 600, { clickable: true }),
    ];
    const taps = buildChoices(nodes).filter((choice) => choice.action.kind === "tap");
    expect(taps[0]?.text).toBe("tap scan.pdf: Dr. Weber - Blood test (LinearLayout)");
    expect(taps[0]).toMatchObject({ action: { target: { label: "scan.pdf" } } });
  });

  it("keeps only the front app", () => {
    const nodes = [
      node("Open", 100, { clickable: true, packageName: APP }),
      node("Settings", 200, { clickable: true, packageName: APP }),
      node("Foreign", 300, { clickable: true, packageName: "com.other.app" }),
      node("System", 400, { clickable: true, packageName: "com.android.systemui" }),
    ];
    const taps = buildChoices(nodes).filter((choice) => choice.action.kind === "tap");
    expect(taps.map((choice) => choice.text)).toEqual(["tap Open (TextView)", "tap Settings (TextView)"]);
  });

  it("keeps both the row and a clickable switch inside it, with different centres", () => {
    const row = node("", 200, {
      className: "android.widget.LinearLayout",
      clickable: true,
      bounds: bounds(0, 200, 1000, 330),
    });
    const title = node("Dark theme", 235, { bounds: bounds(50, 235, 700, 295) });
    const toggle = node("", 235, {
      className: "android.widget.Switch",
      clickable: true,
      checked: false,
      bounds: bounds(800, 235, 950, 295),
    });
    const choices = buildChoices([row, title, toggle]);
    const taps = choices.filter((choice) => choice.action.kind === "tap");
    expect(taps.map((choice) => choice.text)).toEqual([
      "tap Dark theme (row)",
      "tap switch of Dark theme (Switch, unchecked)",
    ]);
    expect(taps.map(choiceKey)).toEqual(["tap:Dark theme", "tap:switch of Dark theme"]);
    const rowTarget = taps[0]?.action.kind === "tap" ? taps[0].action.target : undefined;
    const switchTarget = taps[1]?.action.kind === "tap" ? taps[1].action.target : undefined;
    expect(rowTarget?.center).toEqual({ x: 500, y: 265 });
    expect(switchTarget?.center).toEqual({ x: 875, y: 265 });
    expect(rowTarget?.center).not.toEqual(switchTarget?.center);
  });

  it("stays one choice when the switch inside a clickable row is not separately clickable", () => {
    const row = node("", 200, {
      className: "android.widget.LinearLayout",
      clickable: true,
      bounds: bounds(0, 200, 1000, 330),
    });
    const title = node("Dark theme", 235, { bounds: bounds(50, 235, 700, 295) });
    const toggle = node("", 235, {
      className: "android.widget.Switch",
      clickable: false,
      checked: false,
      bounds: bounds(800, 235, 950, 295),
    });
    const taps = buildChoices([row, title, toggle]).filter((choice) => choice.action.kind === "tap");
    expect(taps.map((choice) => choice.text)).toEqual(["tap Dark theme (LinearLayout, unchecked)"]);
  });

  it("leaves out a huge clickable container with clickable elements inside", () => {
    const container = node("", 0, {
      className: "android.widget.FrameLayout",
      text: "Whole screen",
      clickable: true,
      bounds: bounds(0, 0, 1000, 1000),
    });
    const first = node("First", 100, {
      className: "android.widget.Button",
      clickable: true,
      bounds: bounds(100, 100, 400, 200),
    });
    const second = node("Second", 300, {
      className: "android.widget.Button",
      clickable: true,
      bounds: bounds(500, 300, 900, 400),
    });
    const taps = buildChoices([container, first, second]).filter((choice) => choice.action.kind === "tap");
    expect(taps.map((choice) => choice.text)).toEqual(["tap First (Button)", "tap Second (Button)"]);
  });

  it("does not take the first inner text as the label of a huge clickable container", () => {
    const container = node("", 0, {
      className: "android.widget.LinearLayout",
      resourceId: `${APP}:id/huge`,
      clickable: true,
      bounds: bounds(0, 0, 1000, 1000),
    });
    const inner = node("Inside title", 200, { bounds: bounds(100, 200, 800, 260) });
    const taps = buildChoices([container, inner]).filter((choice) => choice.action.kind === "tap");
    expect(taps).toHaveLength(1);
    expect(taps[0]?.text).not.toContain("Inside title");
    expect(taps[0]?.text).toContain("huge");
  });

  it("drops invisible, disabled, off-screen and duplicate elements", () => {
    const visible = node("Shown", 100, { clickable: true });
    const hidden = node("Hidden", 200, { clickable: true, visibleToUser: false });
    const disabled = node("Disabled", 300, { clickable: true, enabled: false });
    const empty = node("Empty", 400, { clickable: true, bounds: bounds(10, 400, 10, 480) });
    const left = node("Left", 500, { clickable: true, bounds: bounds(-300, 500, -20, 580) });
    const duplicate = node("Shown", 100, { clickable: true });
    const choices = buildChoices([visible, hidden, disabled, empty, left, duplicate]);
    expect(choices.filter((choice) => choice.action.kind === "tap").map((choice) => choice.text)).toEqual([
      "tap Shown (TextView)",
    ]);
  });

  it("types allowed keys and never the values, and skips password fields", () => {
    const email = node("", 100, {
      className: "android.widget.EditText",
      description: "Email",
      resourceId: `${APP}:id/email`,
      clickable: true,
      bounds: bounds(50, 100, 950, 220),
    });
    const password = node("", 300, {
      className: "android.widget.EditText",
      description: "Password",
      resourceId: `${APP}:id/password`,
      clickable: true,
      bounds: bounds(50, 300, 950, 420),
    });
    const hiddenPassword = node("", 500, {
      className: "android.widget.EditText",
      text: "Enter password",
      clickable: true,
      bounds: bounds(50, 500, 950, 620),
    });
    const values = { name: "Ada Lovelace", code: "S3cret!" };
    const choices = buildChoices([email, password, hiddenPassword], values);
    const types = choices.filter((choice) => choice.action.kind === "type");
    expect(types.map((choice) => choice.text)).toEqual([
      "type name into Email",
      "type code into Email",
    ]);
    for (const choice of types) expect(choice.text).not.toMatch(/Ada|Lovelace|S3cret/);
    expect(types.map(choiceKey)).toEqual(["type:name:Email", "type:code:Email"]);
    const first = types[0];
    expect(first?.action.kind === "type" ? first.action.value : undefined).toBe("Ada Lovelace");
  });

  it("cuts element labels at 80 characters", () => {
    const long = "A".repeat(100);
    const choices = buildChoices([node(long, 100, { clickable: true, className: "android.widget.Button" })]);
    const tap = choices.find((choice) => choice.action.kind === "tap");
    expect(tap?.action.kind).toBe("tap");
    expect(tap?.action.kind === "tap" ? tap.action.target.label.length : 0).toBe(80);
    expect(tap?.action.kind === "tap" ? tap.action.target.label.endsWith("…") : false).toBe(true);
    expect(tap?.text).toBe(`tap ${long.slice(0, 79)}… (Button)`);
  });

  it("caps the list at 60 choices and always keeps the five fixed ones", () => {
    const nodes = Array.from({ length: 80 }, (_, index) =>
      node(`Item ${index}`, 100 + index * 90, { clickable: true, className: "android.widget.Button" }),
    );
    const choices = buildChoices(nodes);
    expect(choices).toHaveLength(MAX_CHOICES);
    expect(choices.map((choice) => choice.number)).toEqual(Array.from({ length: MAX_CHOICES }, (_, index) => index + 1));
    expect(choices.slice(-5).map((choice) => choice.text)).toEqual(["scroll down", "scroll up", "back", "done", "stuck"]);
    expect(choices.slice(-5).map((choice) => choice.action)).toEqual([
      { kind: "scroll", direction: "down" },
      { kind: "scroll", direction: "up" },
      { kind: "back" },
      { kind: "done" },
      { kind: "stuck" },
    ]);
  });

  it("still offers the fixed choices on an empty screen", () => {
    const choices = buildChoices([]);
    expect(choices.map((choice) => choice.text)).toEqual(["scroll down", "scroll up", "back", "done", "stuck"]);
    expect(choices.map(choiceKey)).toEqual(["scroll:down", "scroll:up", "back", "done", "stuck"]);
  });
});

describe("screenTexts", () => {
  it("collects visible non-tappable front-app text and leaves out password fields", () => {
    const nodes = [
      node("Display", 100, { clickable: false }),
      node("Dark theme is on", 180, { clickable: false }),
      node("Dark theme", 260, { clickable: true, className: "android.widget.Button" }),
      node("secret123", 340, {
        className: "android.widget.EditText",
        description: "Password",
        resourceId: `${APP}:id/password`,
        clickable: true,
      }),
      node("blue mug", 420, {
        className: "android.widget.EditText",
        description: "Search",
        clickable: true,
      }),
      node("Hidden", 500, { visibleToUser: false }),
      node("Other app", 580, { packageName: "com.other.app" }),
    ];
    const lines = screenTexts(nodes);
    expect(lines).toContain("Display");
    expect(lines).toContain("Dark theme is on");
    expect(lines).toContain("blue mug");
    expect(lines).toContain("Search");
    expect(lines).not.toContain("Dark theme");
    expect(lines.join(" ")).not.toContain("secret123");
    expect(lines.join(" ")).not.toContain("Password");
    expect(lines).not.toContain("Hidden");
    expect(lines).not.toContain("Other app");
  });

  it("caps screen text at 40 lines of 80 characters", () => {
    const nodes = Array.from({ length: 50 }, (_, index) =>
      node(`${index} ${"x".repeat(100)}`, 100 + index * 40, { clickable: false }),
    );
    const lines = screenTexts(nodes);
    expect(lines).toHaveLength(40);
    for (const line of lines) {
      expect(line.length).toBeLessThanOrEqual(80);
      expect(line.endsWith("…")).toBe(true);
    }
  });
});
