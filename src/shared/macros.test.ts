import { describe, expect, it } from "vitest";
import {
  appendRecordedStep,
  isUsersOwn,
  MACRO_KEY_CODES,
  macroKeyFromCode,
  macroParameterNames,
  macroSchema,
  macroStepSchema,
  normalizedToPoint,
  pointToNormalized,
  renderMacroText,
} from "./macros.js";

const validMacro = {
  id: "macro-1",
  name: "Order coffee",
  createdBy: "user",
  steps: [
    { kind: "launch_app", package: "com.example.coffee" },
    { kind: "tap", target: { text: "Search" }, position: { x: 0.5, y: 0.2 } },
    { kind: "type", text: "latte {{size}}" },
    { kind: "key", key: "enter" },
    { kind: "wait", ms: 500 },
    { kind: "swipe", from: { x: 0.5, y: 0.8 }, to: { x: 0.5, y: 0.3 } },
  ],
};

describe("macro schema", () => {
  it("accepts keyboard rescue steps: modifiers, checkpoints and voice", () => {
    const macro = macroSchema.parse({
      ...validMacro,
      steps: [
        { kind: "key", key: "right", modifiers: { alt: true } },
        { kind: "voice", text: "Hey Google, open developer options" },
        { kind: "checkpoint", text: "Developer options" },
      ],
    });
    expect(macro.steps[0]).toEqual({ kind: "key", key: "right", modifiers: { alt: true } });
    expect(macroSchema.safeParse({ ...validMacro, steps: [{ kind: "voice", text: "  " }] }).success).toBe(false);
    expect(macroSchema.safeParse({ ...validMacro, steps: [{ kind: "checkpoint", text: "" }] }).success).toBe(false);
    expect(macroSchema.safeParse({ ...validMacro, steps: [{ kind: "key", key: "enter", modifiers: { meta: true } }] }).success).toBe(
      false,
    );
  });

  it("accepts a macro and fills in schema version and swipe duration defaults", () => {
    const macro = macroSchema.parse(validMacro);
    expect(macro.schemaVersion).toBe(2);
    expect(macro.id).toBe("macro-1");
    expect(macro.name).toBe("Order coffee");
    const swipe = macro.steps.find((step) => step.kind === "swipe");
    expect(swipe?.kind === "swipe" && swipe.durationMs).toBe(300);
  });

  it("trims names and createdBy", () => {
    const macro = macroSchema.parse({ ...validMacro, name: "  Coffee  ", createdBy: "  claude-code " });
    expect(macro.name).toBe("Coffee");
    expect(macro.createdBy).toBe("claude-code");
  });

  it("rejects invalid macros and steps", () => {
    expect(macroSchema.safeParse({ ...validMacro, steps: [] }).success).toBe(false);
    expect(macroSchema.safeParse({ ...validMacro, name: "   " }).success).toBe(false);
    expect(macroSchema.safeParse({ ...validMacro, id: "../escape" }).success).toBe(false);
    expect(macroSchema.safeParse({ ...validMacro, extra: true }).success).toBe(false);
    expect(macroSchema.safeParse({ ...validMacro, steps: [{ kind: "tap", position: { x: 1.2, y: 0.5 } }] }).success).toBe(false);
    expect(macroSchema.safeParse({ ...validMacro, steps: [{ kind: "tap", target: {}, position: { x: 0.5, y: 0.5 } }] }).success).toBe(false);
    expect(macroSchema.safeParse({ ...validMacro, steps: [{ kind: "key", key: "volume" }] }).success).toBe(false);
    expect(macroSchema.safeParse({ ...validMacro, steps: [{ kind: "wait", ms: 0 }] }).success).toBe(false);
    expect(macroSchema.safeParse({ ...validMacro, steps: [{ kind: "launch_app", package: "not a package" }] }).success).toBe(false);
    expect(macroSchema.safeParse({ ...validMacro, steps: [{ kind: "type", text: "" }] }).success).toBe(false);
  });

  it("accepts targets by resource id, text, description and class", () => {
    for (const target of [
      { resourceId: "com.example:id/login" },
      { text: "Sign in" },
      { desc: "Settings" },
      { className: "android.widget.Button" },
      { text: "Sign in", className: "android.widget.Button" },
    ]) {
      const parsed = macroSchema.safeParse({
        ...validMacro,
        steps: [{ kind: "tap", target, position: { x: 0.5, y: 0.5 } }],
      });
      expect(parsed.success).toBe(true);
    }
  });
});

describe("macro helpers", () => {
  it("fills parameters in typed text and fails when one is missing", () => {
    expect(renderMacroText("latte {{ size }} for {{name}}", { size: "large", name: "Sam" })).toBe("latte large for Sam");
    expect(renderMacroText("plain text", {})).toBe("plain text");
    expect(() => renderMacroText("latte {{size}}", {})).toThrow(/Missing parameter size/);
  });

  it("lists parameter names in order of first use", () => {
    expect(
      macroParameterNames([
        { kind: "type", text: "{{a}} then {{b}} and {{a}}" },
        { kind: "wait", ms: 10 },
        { kind: "type", text: "{{c}}" },
      ]),
    ).toEqual(["a", "b", "c"]);
  });

  it("joins consecutive recorded typing into one step and keeps other steps separate", () => {
    let steps = appendRecordedStep([], { kind: "type", text: "h" });
    steps = appendRecordedStep(steps, { kind: "type", text: "i" });
    steps = appendRecordedStep(steps, { kind: "key", key: "enter" });
    steps = appendRecordedStep(steps, { kind: "type", text: "x" });
    expect(steps).toEqual([
      { kind: "type", text: "hi" },
      { kind: "key", key: "enter" },
      { kind: "type", text: "x" },
    ]);
  });

  it("maps Android key codes to macro keys", () => {
    expect(macroKeyFromCode(MACRO_KEY_CODES.back)).toBe("back");
    expect(macroKeyFromCode(MACRO_KEY_CODES.enter)).toBe("enter");
    expect(macroKeyFromCode(999)).toBeUndefined();
  });

  it("converts between video pixels and normalized points", () => {
    expect(pointToNormalized({ x: 540, y: 1200 }, { width: 1080, height: 2400 })).toEqual({ x: 0.5, y: 0.5 });
    expect(normalizedToPoint({ x: 0.5, y: 0.5 }, { width: 1080, height: 2400 })).toEqual({ x: 540, y: 1200 });
    expect(normalizedToPoint({ x: 1, y: 1 }, { width: 1080, height: 2400 })).toEqual({ x: 1079, y: 2399 });
    expect(pointToNormalized({ x: -5, y: 9999 }, { width: 1080, height: 2400 })).toEqual({ x: 0, y: 1 });
  });
});

describe("macros for every device", () => {
  const base = { id: "a", name: "A", createdBy: "user" };
  const click = { kind: "tap", target: { role: "button", name: "Search" } };

  it("reads a version 1 file as a phone macro", () => {
    const macro = macroSchema.parse({ schemaVersion: 1, ...base, steps: [{ kind: "launch_app", package: "com.example" }] });
    expect(macro.devices).toEqual([{ id: "phone", kind: "phone" }]);
  });

  it("takes several devices, and checks each step against its own", () => {
    const devices = [
      { id: "shop", kind: "browser", scope: "web:example.com" },
      { id: "phone", kind: "phone" },
    ];
    expect(macroSchema.safeParse({ ...base, devices, steps: [click, { kind: "photo", on: "phone" }] }).success).toBe(true);
    expect(macroSchema.safeParse({ ...base, devices, steps: [{ kind: "photo" }] }).error?.issues[0]?.message).toContain("works on phones");
    expect(macroSchema.safeParse({ ...base, devices, steps: [{ ...click, on: "tablet" }] }).success).toBe(false);
    expect(macroSchema.safeParse({ ...base, devices, steps: [{ kind: "tap", position: { x: 0.5, y: 0.5 } }] }).success).toBe(false);
  });

  it("refuses a tap without a target and a position", () => {
    expect(macroStepSchema.safeParse({ kind: "tap" }).success).toBe(false);
  });

  it("finds the blanks in every text", () => {
    expect(
      macroParameterNames([
        { kind: "open", what: "https://example.com/{{city}}" },
        { kind: "fill", target: { name: "Name" }, text: "{{name}}" },
      ]),
    ).toEqual(["city", "name"]);
  });

  it("knows whose macro it is", () => {
    expect(isUsersOwn({ createdBy: "user" })).toBe(true);
    expect(isUsersOwn({ createdBy: "user", changedBy: ["helper"] })).toBe(false);
    expect(isUsersOwn({ createdBy: "helper" })).toBe(false);
  });
});
