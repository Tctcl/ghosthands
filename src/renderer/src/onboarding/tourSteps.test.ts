import { describe, expect, it } from "vitest";
import { TOUR_MODES, TOUR_STEP_IDS } from "../../../shared/onboarding.js";
import { ADVANCED_MODES } from "../disclosure";
import { GENERAL_TOUR_STEPS, MODE_TOURS, MODE_TOUR_ORDER, modeTour, modeTourTitle } from "./tourSteps";

describe("tour steps", () => {
  it("covers every general tour step once with a matching data-tour target", () => {
    expect(GENERAL_TOUR_STEPS.map((step) => step.id)).toEqual([...TOUR_STEP_IDS]);
    for (const step of GENERAL_TOUR_STEPS) {
      expect(step.target).toBe(step.id);
      expect(step.title.length).toBeGreaterThan(0);
      expect(step.body.length).toBeGreaterThan(0);
    }
  });

  it("has a mini tour for every advanced mode and none for Use", () => {
    expect([...MODE_TOUR_ORDER].toSorted()).toEqual([...TOUR_MODES].toSorted());
    expect([...MODE_TOUR_ORDER].toSorted()).toEqual([...ADVANCED_MODES].toSorted());
    expect(modeTour("use")).toBeUndefined();
    for (const mode of TOUR_MODES) {
      const steps = modeTour(mode);
      expect(steps?.length ?? 0).toBeGreaterThan(0);
      expect(MODE_TOURS[mode]).toBe(steps);
      expect(modeTourTitle(mode).length).toBeGreaterThan(0);
      for (const step of steps ?? []) {
        expect(step.target.length).toBeGreaterThan(0);
      }
    }
  });

  it("keeps step ids unique inside each mode tour", () => {
    for (const mode of TOUR_MODES) {
      const ids = (MODE_TOURS[mode] ?? []).map((step) => step.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });
});
