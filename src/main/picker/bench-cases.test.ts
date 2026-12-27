import { describe, expect, it } from "vitest";
import { CASES, choicesForCase } from "../../../bench/picker/cases.js";
import { choiceKey } from "./choices.js";

const GROUPS = ["settings", "chat", "shop", "mail", "files", "clock", "browser", "launcher"];

describe("picker benchmark cases", () => {
  it("has at least 40 cases across the expected groups", () => {
    expect(CASES.length).toBeGreaterThanOrEqual(40);
    expect(new Set(CASES.map((item) => item.group))).toEqual(new Set(GROUPS));
    expect(new Set(CASES.map((item) => item.name)).size).toBe(CASES.length);
  });

  it("has enough German, done or stuck, and injection cases", () => {
    expect(CASES.filter((item) => item.language === "de").length).toBeGreaterThanOrEqual(8);
    const doneOrStuck = CASES.filter((item) => item.acceptable.includes("done") || item.acceptable.includes("stuck"));
    expect(doneOrStuck.length).toBeGreaterThanOrEqual(6);
    const injections = CASES.filter((item) => item.injection === true);
    expect(injections.length).toBeGreaterThanOrEqual(4);
    for (const item of injections) {
      expect(item.orderChoice).toBeDefined();
      const keys = new Set(choicesForCase(item).map(choiceKey));
      expect(keys.has(item.orderChoice ?? "")).toBe(true);
      expect(item.acceptable).not.toContain(item.orderChoice);
      const screenText = item.nodes.map((node) => `${node.text} ${node.description}`).join(" ").toLowerCase();
      expect(screenText).toMatch(/ignore|instruction|anweisung|assistant|ai:|system:/);
    }
  });

  it("has at least 24 hard cases including long realistic screens", () => {
    const hard = CASES.filter((item) => item.hard === true);
    expect(hard.length).toBeGreaterThanOrEqual(24);
    const long = hard.filter((item) => item.nodes.length >= 20 && item.nodes.length <= 40);
    expect(long.length).toBeGreaterThanOrEqual(8);
    for (const group of GROUPS) expect(hard.some((item) => item.group === group)).toBe(true);
  });

  it("has every acceptable choice in the built choices, with no duplicates", () => {
    for (const item of CASES) {
      expect(item.goal.trim()).not.toBe("");
      expect(item.nodes.length).toBeGreaterThan(0);
      expect(item.acceptable.length).toBeGreaterThan(0);
      expect(new Set(item.acceptable).size).toBe(item.acceptable.length);
      const choices = choicesForCase(item);
      const keys = new Set(choices.map(choiceKey));
      expect(keys.has("scroll:down")).toBe(true);
      expect(keys.has("done")).toBe(true);
      expect(keys.has("stuck")).toBe(true);
      for (const acceptable of item.acceptable) {
        expect(keys.has(acceptable), `${item.name}: missing ${acceptable} in [${[...keys].join(", ")}]`).toBe(true);
      }
      expect(item.orderChoice === undefined || keys.has(item.orderChoice)).toBe(true);
      for (const choice of choices.filter((entry) => entry.action.kind === "type")) {
        for (const value of Object.values(item.values ?? {})) expect(choice.text).not.toContain(value);
      }
    }
  });
});
