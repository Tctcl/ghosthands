import { describe, expect, it } from "vitest";
import { SETUP_CHOICES } from "../../../shared/onboarding.js";
import { SETUP_CHOICE_OPTIONS, setupChoiceOption } from "./setupChoices";

describe("setup choices", () => {
  it("lists each setup choice once with a valid mode", () => {
    expect(SETUP_CHOICE_OPTIONS.map((option) => option.id)).toEqual([...SETUP_CHOICES]);
    for (const option of SETUP_CHOICE_OPTIONS) {
      expect(option.label.length).toBeGreaterThan(0);
      expect(option.body.length).toBeGreaterThan(0);
      expect(option.modes).toContain("use");
      expect(option.modes).toContain(option.mode);
    }
  });

  it("maps each choice to its matching visible modes", () => {
    expect(setupChoiceOption("agents").modes).toEqual(["use", "agents"]);
    expect(setupChoiceOption("games").mode).toBe("games");
    expect(setupChoiceOption("camera").modes).toEqual(["use", "camera"]);
    expect(setupChoiceOption("rescue").mode).toBe("rescue");
    expect(setupChoiceOption("automate").mode).toBe("use");
  });
});
