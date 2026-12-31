import { describe, expect, it } from "vitest";
import { SWITCH_ENABLED } from "../../../shared/features.js";
import { parseOnboardingProgress } from "../../../shared/onboarding.js";
import { createSetupFlowState, currentSetupStep, legacySetupStepId, setupFlowReducer } from "./setupReducer";
import { ALL_SETUP_FLOW_STEPS, SETUP_FLOW_STEPS, setupFlowSteps, setupFlowStepInfo } from "./setupSteps";

describe("setup step list", () => {
  it("leaves the sharing step out while sharing is not available", () => {
    expect(setupFlowSteps({ sharing: false })).not.toContain("sharing");
    expect(SETUP_FLOW_STEPS).not.toContain("sharing");
  });

  it("shows ADB only while adb is missing", () => {
    expect(setupFlowSteps({ sharing: false, adbMissing: true })).toContain("adb");
    expect(setupFlowSteps({ sharing: false, adbMissing: false })).not.toContain("adb");
    expect(setupFlowSteps({ sharing: false })).toContain("adb");
  });

  it("calls the phone step Devices and marks it optional", () => {
    const info = setupFlowStepInfo("phone");
    expect(info.label).toBe("Devices");
    expect(info.title).toBe("Set up your devices");
    expect(info.optional).toBe(true);
  });

  it("shows the sharing step right after welcome when sharing is available", () => {
    const steps = setupFlowSteps({ sharing: true });
    expect(steps.indexOf("sharing")).toBe(1);
    expect(steps[0]).toBe("welcome");
    expect(steps.length).toBe(setupFlowSteps({ sharing: false }).length + 1);
  });

  it("keeps the switch step gated the same way in both lists", () => {
    for (const sharing of [false, true]) {
      expect(setupFlowSteps({ sharing }).includes("switch")).toBe(SWITCH_ENABLED);
    }
    expect(ALL_SETUP_FLOW_STEPS.indexOf("sharing")).toBe(1);
  });

  it("marks sharing optional, so it can be skipped without saving anything", () => {
    expect(setupFlowStepInfo("sharing").optional).toBe(true);
  });

  it("walks the sharing step and skips it when it is optional", () => {
    const steps = setupFlowSteps({ sharing: true });
    let state = createSetupFlowState(undefined, [], steps);
    state = setupFlowReducer(state, { type: "next" });
    expect(currentSetupStep(state)).toBe("sharing");
    state = setupFlowReducer(state, { type: "skip" });
    expect(currentSetupStep(state)).toBe("adb");
    expect(state.skipped).toEqual(["sharing"]);
  });

  it("resumes a saved step on the list of this run", () => {
    const withSharing = setupFlowSteps({ sharing: true });
    expect(currentSetupStep(createSetupFlowState("adb", [], withSharing))).toBe("adb");
    expect(currentSetupStep(createSetupFlowState("sharing", [], withSharing))).toBe("sharing");
    // Without sharing, a resume on the sharing step moves to the next step this run shows.
    expect(currentSetupStep(createSetupFlowState("sharing", [], setupFlowSteps({ sharing: false })))).toBe("adb");
  });

  it("keeps saved progress readable: old ids still map", () => {
    const progress = parseOnboardingProgress(JSON.stringify({ setupSteps: ["welcome", "connect", "bogus"] }));
    expect(progress.setupSteps).toEqual(["welcome", "connect"]);
    expect(legacySetupStepId("connect")).toBe("phone");
    expect(legacySetupStepId("welcome")).toBe("welcome");
  });
});
