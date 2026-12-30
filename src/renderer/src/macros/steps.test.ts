import { describe, expect, it } from "vitest";
import { macroStepSchema, stepProblem, type MacroDeviceKind, type MacroStep } from "../../../shared/macros.js";
import { draftFromStep, stepFromDraft, type StepDraft, type StepDraftResult } from "./stepDraft";
import {
  STEP_KINDS,
  addStep,
  allowedStepKinds,
  keptDraftSteps,
  moveItem,
  moveStep,
  removeStep,
  replaceStep,
  roleChoices,
  toggleUnticked,
  defaultStep,
} from "./steps";

const KINDS: readonly MacroDeviceKind[] = ["phone", "browser", "desktop"];

function okStep(result: StepDraftResult): MacroStep {
  expect(result.ok).toBe(true);
  if (result.ok) return result.step;
  throw new Error(result.problem);
}

describe("step kinds per device", () => {
  it("uses stepProblem to allow the right kinds", () => {
    const phone = allowedStepKinds("phone");
    const browser = allowedStepKinds("browser");
    const desktop = allowedStepKinds("desktop");
    expect(phone).toContain("type");
    expect(phone).toContain("photo");
    expect(phone).not.toContain("select");
    expect(browser).not.toContain("type");
    expect(browser).not.toContain("photo");
    expect(browser).toContain("fill");
    expect(browser).toContain("select");
    expect(desktop).toContain("select");
    expect(desktop).not.toContain("voice");
    expect(phone.length + browser.length + desktop.length).toBeGreaterThan(STEP_KINDS.length);
  });

  it("gives every allowed kind a default step that validates and works on that device", () => {
    for (const kind of KINDS) {
      for (const stepKind of allowedStepKinds(kind)) {
        const step = defaultStep(stepKind, kind, "slot");
        expect(macroStepSchema.safeParse(step).success).toBe(true);
        expect(stepProblem(step, kind)).toBeUndefined();
        expect(step.on).toBe("slot");
        // Every draft round-trips back to a valid step of the same kind.
        const draft = draftFromStep(step, "slot");
        const result = stepFromDraft(step, draft, kind);
        expect(okStep(result).kind).toBe(stepKind);
      }
    }
  });

  it("offers common roles in plain words plus the role already set", () => {
    const common = roleChoices("");
    expect(common.map((choice) => choice.label)).toEqual([
      "Any role",
      "Button",
      "Link",
      "Field",
      "Tick box",
      "List",
      "Tab",
      "Menu entry",
    ]);
    expect(common.map((choice) => choice.value)).toContain("textbox");
    expect(common.map((choice) => choice.value)).toContain("checkbox");
    expect(roleChoices("combobox").find((choice) => choice.label === "List")?.value).toBe("combobox");
    expect(roleChoices("listbox").find((choice) => choice.label === "List")?.value).toBe("listbox");
    const custom = roleChoices("searchbox");
    expect(custom.at(-1)).toEqual({ value: "searchbox", label: "searchbox" });
    expect(roleChoices("button").some((choice) => choice.value === "searchbox")).toBe(false);
  });

  it("does not allow select on a phone and rejects it when editing", () => {
    const step = defaultStep("select", "phone");
    const result = stepFromDraft(step, draftFromStep(step), "phone");
    expect(result).toEqual({ ok: false, problem: "Phones have no select step. Tap the list and then the entry." });
  });
});

describe("edit operations", () => {
  const one: MacroStep = { kind: "wait", ms: 100 };
  const two: MacroStep = { kind: "wait", ms: 200 };
  const three: MacroStep = { kind: "wait", ms: 300 };

  it("moves steps up and down and leaves the ends alone", () => {
    const steps = [one, two, three];
    expect(moveStep(steps, 1, -1)).toEqual([two, one, three]);
    expect(moveStep(steps, 0, -1)).toBe(steps);
    expect(moveStep(steps, 2, 1)).toBe(steps);
    expect(moveItem(steps, 0, 1)).toEqual([two, one, three]);
  });

  it("removes and replaces one step by index", () => {
    expect(removeStep([one, two, three], 1)).toEqual([one, three]);
    expect(removeStep([one, two], 9)).toEqual([one, two]);
    expect(replaceStep([one, two], 0, three)).toEqual([three, two]);
    expect(replaceStep([one, two], 9, three)).toEqual([one, two]);
  });

  it("adds a step at the end", () => {
    expect(addStep([one], two)).toEqual([one, two]);
  });

  it("keeps only the ticked draft steps", () => {
    expect(keptDraftSteps([one, two, three], new Set())).toEqual([one, two, three]);
    expect(keptDraftSteps([one, two, three], new Set([0, 2]))).toEqual([two]);
    const toggled = toggleUnticked(toggleUnticked(new Set<number>(), 1), 1);
    expect([...toggled]).toEqual([]);
    expect([...toggleUnticked(new Set<number>(), 1)]).toEqual([1]);
  });
});

describe("step fields in plain form controls", () => {
  it("keeps a fill target's text apart from the text it fills in", () => {
    const step: MacroStep = {
      kind: "fill",
      target: { role: "textbox", name: "Email", text: "Email address" },
      text: "me@example.com",
    };
    const draft = draftFromStep(step);
    expect(draft.name).toBe("Email");
    expect(draft.targetText).toBe("Email address");
    expect(draft.text).toBe("me@example.com");
    const result = stepFromDraft(step, draft, "browser");
    expect(okStep(result)).toEqual(step);
  });

  it("validates typed values and explains what is wrong", () => {
    const tap = defaultStep("tap", "phone");
    const draft = draftFromStep(tap);
    const cleared: StepDraft = { ...draft, role: "", name: "", targetText: "" };
    expect(stepFromDraft(tap, cleared, "phone")).toEqual({ ok: false, problem: "Give a target or a position." });
    const positioned: StepDraft = { ...cleared, posX: "50", posY: "25" };
    const positionedResult = stepFromDraft(tap, positioned, "phone");
    expect(okStep(positionedResult).kind).toBe("tap");
    expect((okStep(positionedResult) as Extract<MacroStep, { kind: "tap" }>).position).toEqual({ x: 0.5, y: 0.25 });

    const wait = defaultStep("wait", "phone");
    expect(stepFromDraft(wait, { ...draftFromStep(wait), ms: "0" }, "phone")).toEqual({
      ok: false,
      problem: "Wait time must be a whole number from 1 to 60000.",
    });
  });

  it("checks browser and program step rules from stepProblem", () => {
    const tap = defaultStep("tap", "browser");
    const draft = draftFromStep(tap);
    expect(stepFromDraft(tap, { ...draft, role: "", name: "", targetText: "", posX: "50", posY: "50" }, "browser")).toEqual({
      ok: false,
      problem: "On browsers a click needs the name of what to click.",
    });
    const fill = defaultStep("fill", "browser");
    expect(stepFromDraft(fill, { ...draftFromStep(fill), role: "", name: "", targetText: "Email" }, "browser")).toEqual({
      ok: false,
      problem: "On browsers things are found by role and name.",
    });
  });

  it("reads and writes key modifiers and game moves", () => {
    const key: MacroStep = { kind: "key", key: "right", modifiers: { alt: true }, on: "phone" };
    const keyDraft = draftFromStep(key);
    expect(keyDraft.alt).toBe(true);
    const keyResult = stepFromDraft(key, keyDraft, "phone");
    expect(okStep(keyResult)).toEqual(key);

    const game = defaultStep("game", "phone");
    const gameDraft = draftFromStep(game);
    expect(gameDraft.moves).toHaveLength(1);
    const gameResult = stepFromDraft(game, { ...gameDraft, moves: [] }, "phone");
    expect(gameResult).toEqual({ ok: false, problem: "Add at least one move." });
  });

  it("handles browser click kinds and phone keys", () => {
    const browserClick = defaultStep("tap", "browser");
    const draft = draftFromStep(browserClick);
    expect(stepFromDraft(browserClick, { ...draft, how: "double" }, "browser")).toEqual({
      ok: false,
      problem: "Browsers have only the plain click.",
    });
    const press = defaultStep("press", "phone");
    expect(stepFromDraft(press, { ...draftFromStep(press), key: "Enter" }, "phone")).toEqual({
      ok: false,
      problem: "Phones don't know the key Enter. Use one of: back, home, recents, enter, backspace, delete, tab, escape, up, down, left, right, page_up, page_down, move_home, move_end, search, menu.",
    });
  });
});
