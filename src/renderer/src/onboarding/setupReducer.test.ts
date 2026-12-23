import { describe, expect, it } from "vitest";
import {
  canGoBack,
  createSetupFlowState,
  currentSetupStep,
  isLastSetupStep,
  legacySetupStepId,
  setupFlowReducer,
  setupStepIsDone,
  setupStepIsOptional,
} from "./setupReducer";
import { SWITCH_ENABLED } from "../../../shared/features.js";
import { SETUP_FLOW_STEPS } from "./setupSteps";

describe("setup flow reducer", () => {
  it("starts at Welcome and walks all six steps in order", () => {
    let state = createSetupFlowState();
    expect(currentSetupStep(state)).toBe("welcome");
    expect(canGoBack(state)).toBe(false);
    expect(isLastSetupStep(state)).toBe(false);

    for (let index = 0; index < SETUP_FLOW_STEPS.length - 1; index += 1) {
      state = setupFlowReducer(state, { type: "next" });
      expect(state.index).toBe(index + 1);
      expect(currentSetupStep(state)).toBe(SETUP_FLOW_STEPS[index + 1]);
      expect(setupStepIsDone(state, SETUP_FLOW_STEPS[index] ?? "welcome")).toBe(true);
      expect(state.done).toBe(false);
    }

    expect(isLastSetupStep(state)).toBe(true);
    state = setupFlowReducer(state, { type: "next" });
    expect(state.done).toBe(true);
    expect(state.index).toBe(SETUP_FLOW_STEPS.length - 1);
    expect(state.completed).toEqual([...SETUP_FLOW_STEPS]);
  });

  it("goes back without clearing completed steps and stops at Welcome", () => {
    let state = createSetupFlowState();
    state = setupFlowReducer(state, { type: "next" });
    state = setupFlowReducer(state, { type: "next" });
    expect(state.index).toBe(2);
    state = setupFlowReducer(state, { type: "back" });
    expect(state.index).toBe(1);
    expect(currentSetupStep(state)).toBe("adb");
    expect(setupStepIsDone(state, "welcome")).toBe(true);
    state = setupFlowReducer(state, { type: "back" });
    state = setupFlowReducer(state, { type: "back" });
    expect(state.index).toBe(0);
    expect(currentSetupStep(state)).toBe("welcome");
  });

  it("clears done when going back from the last step", () => {
    let state = createSetupFlowState("agents");
    expect(isLastSetupStep(state)).toBe(true);
    state = setupFlowReducer(state, { type: "next" });
    expect(state.done).toBe(true);
    state = setupFlowReducer(state, { type: "back" });
    expect(state.done).toBe(false);
    expect(currentSetupStep(state)).toBe("media");
  });

  it("skips only optional steps and marks them skipped", () => {
    const onAdb = createSetupFlowState("adb");
    expect(setupFlowReducer(onAdb, { type: "skip" })).toBe(onAdb);

    let state = createSetupFlowState("media");
    expect(setupStepIsOptional("media")).toBe(true);
    state = setupFlowReducer(state, { type: "skip" });
    expect(state.index).toBe(SETUP_FLOW_STEPS.length - 1);
    expect(currentSetupStep(state)).toBe("agents");
    expect(setupStepIsDone(state, "media")).toBe(true);
    expect(state.skipped).toEqual(["media"]);
    expect(state.completed).toEqual([]);

    state = setupFlowReducer(state, { type: "skip" });
    expect(state.done).toBe(true);
    expect(state.skipped).toEqual(["media", "agents"]);
  });

  it("deduplicates completed steps and clamps direct navigation", () => {
    const state = createSetupFlowState("phone", ["welcome", "welcome", "adb"]);
    expect(state.index).toBe(2);
    expect(state.completed).toEqual(["welcome", "adb"]);
    expect(setupFlowReducer(state, { type: "goTo", index: 99 }).index).toBe(SETUP_FLOW_STEPS.length - 1);
    expect(setupFlowReducer(state, { type: "goTo", index: -5 }).index).toBe(0);
    expect(setupFlowReducer(state, { type: "goTo", index: 2.5 }).index).toBe(2);
  });

  it("resumes after a saved step that this build does not show", () => {
    expect(currentSetupStep(createSetupFlowState("switch"))).toBe(SWITCH_ENABLED ? "switch" : "media");
  });

  it("maps legacy saved step ids onto the new steps", () => {
    expect(legacySetupStepId("welcome")).toBe("welcome");
    expect(legacySetupStepId("adb")).toBe("adb");
    expect(legacySetupStepId("connect")).toBe("phone");
    expect(legacySetupStepId("choice")).toBe("switch");
    expect(legacySetupStepId("media")).toBe("media");
    expect(legacySetupStepId("nope")).toBeUndefined();
  });
});
