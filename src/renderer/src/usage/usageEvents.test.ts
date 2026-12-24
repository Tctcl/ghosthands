import { describe, expect, it } from "vitest";
import { FEATURES, TIMELINE_CONTROLS, TIMELINE_PAGES } from "../../../shared/usage/index.js";
import type { AppView } from "../views/routing";
import {
  USAGE_SETUP_STEP_EVENTS,
  type UsageFeature,
  usageControlOf,
  usageFeatureForView,
  usagePageForView,
  usageSetupStepEvent,
} from "./usageEvents";

const VIEWS: readonly AppView[] = [
  { kind: "canvas" },
  { kind: "workspace", deviceKey: "device-1", section: "overview" },
  { kind: "audio", filter: "all" },
  { kind: "macros" },
  { kind: "rescue" },
  { kind: "settings", section: "general" },
  { kind: "setup" },
];

describe("usage page events", () => {
  it("maps every view kind to a page the report allows", () => {
    expect(VIEWS.map(usagePageForView)).toEqual(["canvas", "device", "audio", "macros", "device", "settings", "setup"]);
    for (const view of VIEWS) expect(TIMELINE_PAGES).toContain(usagePageForView(view));
  });

  it("names a feature only where its own page or panel is the view", () => {
    expect(usageFeatureForView({ kind: "macros" })).toBe("macros");
    expect(usageFeatureForView({ kind: "workspace", deviceKey: "d", section: "rescue" })).toBe("rescue");
    expect(usageFeatureForView({ kind: "rescue" })).toBe("rescue");
    expect(usageFeatureForView({ kind: "settings", section: "agents" })).toBe("agents");
    expect(usageFeatureForView({ kind: "workspace", deviceKey: "d", section: "overview" })).toBeUndefined();
    expect(usageFeatureForView({ kind: "canvas" })).toBeUndefined();
    const named = VIEWS.map(usageFeatureForView).filter((feature): feature is UsageFeature => feature !== undefined);
    expect(named.every((feature) => FEATURES.some((known) => known === feature))).toBe(true);
  });
});

describe("usage setup step events", () => {
  it("reports the five steps the report knows", () => {
    expect(USAGE_SETUP_STEP_EVENTS).toEqual(["welcome", "adb", "phone", "media", "agents"]);
    expect(usageSetupStepEvent("adb")).toBe("adb");
    expect(usageSetupStepEvent("phone")).toBe("phone");
  });

  it("does not report the sharing step, Switch, or the done and skipped markers", () => {
    expect(usageSetupStepEvent("sharing")).toBeUndefined();
    expect(usageSetupStepEvent("switch")).toBeUndefined();
    expect(usageSetupStepEvent("done")).toBeUndefined();
    expect(usageSetupStepEvent("skipped")).toBeUndefined();
    expect(usageSetupStepEvent("")).toBeUndefined();
  });
});

describe("usage control lookup", () => {
  it("finds every listed control and nothing else", () => {
    for (const control of TIMELINE_CONTROLS) expect(usageControlOf(control)).toBe(control);
    expect(usageControlOf("Call Anna")).toBeUndefined();
    expect(usageControlOf("pause-all ")).toBeUndefined();
    expect(usageControlOf(undefined)).toBeUndefined();
  });
});
