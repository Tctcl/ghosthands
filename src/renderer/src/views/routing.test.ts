import { describe, expect, it } from "vitest";
import {
  DEFAULT_AUDIO_FILTER,
  DEFAULT_SETTINGS_SECTION,
  DEFAULT_WORKSPACE_SECTION,
  INITIAL_VIEW,
  canvasHostState,
  routeReducer,
  settingsSectionLabel,
  workspaceSectionLabel,
  type AppView,
} from "./routing";

describe("view routing reducer", () => {
  it("starts on the canvas", () => {
    expect(INITIAL_VIEW).toEqual({ kind: "canvas" });
  });

  it("opens the workspace with a default or given section", () => {
    expect(routeReducer(INITIAL_VIEW, { type: "open-workspace", deviceKey: "SERIAL1" })).toEqual({
      kind: "workspace",
      deviceKey: "SERIAL1",
      section: DEFAULT_WORKSPACE_SECTION,
    });
    expect(
      routeReducer(INITIAL_VIEW, { type: "open-workspace", deviceKey: "SERIAL1", section: "doctor" }),
    ).toEqual({ kind: "workspace", deviceKey: "SERIAL1", section: "doctor" });
    expect(
      routeReducer(INITIAL_VIEW, { type: "open-workspace", deviceKey: "SERIAL1", section: "   " }),
    ).toEqual({ kind: "workspace", deviceKey: "SERIAL1", section: DEFAULT_WORKSPACE_SECTION });
  });

  it("opens audio with a default or given filter", () => {
    expect(routeReducer(INITIAL_VIEW, { type: "open-audio" })).toEqual({
      kind: "audio",
      filter: DEFAULT_AUDIO_FILTER,
    });
    expect(routeReducer(INITIAL_VIEW, { type: "open-audio", filter: "SERIAL1" })).toEqual({
      kind: "audio",
      filter: "SERIAL1",
    });
    expect(routeReducer(INITIAL_VIEW, { type: "open-audio", filter: "" })).toEqual({
      kind: "audio",
      filter: DEFAULT_AUDIO_FILTER,
    });
  });

  it("opens settings with a default or given section", () => {
    expect(routeReducer(INITIAL_VIEW, { type: "open-settings" })).toEqual({
      kind: "settings",
      section: DEFAULT_SETTINGS_SECTION,
    });
    expect(routeReducer(INITIAL_VIEW, { type: "open-settings", section: "agents" })).toEqual({
      kind: "settings",
      section: "agents",
    });
  });

  it("opens macros, flows and setup, and returns to the canvas from any sub-page", () => {
    const views: AppView[] = [
      { kind: "workspace", deviceKey: "SERIAL1", section: "overview" },
      { kind: "audio", filter: "all" },
      { kind: "macros" },
      { kind: "flows" },
      { kind: "settings", section: "devices" },
      { kind: "setup" },
    ];
    expect(routeReducer(INITIAL_VIEW, { type: "open-macros" })).toEqual({ kind: "macros" });
    expect(routeReducer(INITIAL_VIEW, { type: "open-flows" })).toEqual({ kind: "flows" });
    expect(routeReducer(INITIAL_VIEW, { type: "open-setup" })).toEqual({ kind: "setup" });
    expect(routeReducer(INITIAL_VIEW, { type: "open-canvas" })).toEqual({ kind: "canvas" });
    for (const view of views) {
      expect(routeReducer(view, { type: "back" })).toEqual({ kind: "canvas" });
    }
  });

  it("keeps the user on their page when an agent opens a screen", () => {
    const views: AppView[] = [
      { kind: "canvas" },
      { kind: "workspace", deviceKey: "SERIAL1", section: "overview" },
      { kind: "audio", filter: "all" },
      { kind: "macros" },
      { kind: "flows" },
      { kind: "settings", section: "devices" },
      { kind: "setup" },
    ];
    for (const view of views) {
      expect(routeReducer(view, { type: "open-canvas", fromAgent: true })).toEqual(view);
    }
  });

  it("keeps the canvas mounted hidden and inert on other pages", () => {
    expect(canvasHostState({ kind: "canvas" })).toEqual({ active: true, hidden: false, inert: false });
    const otherViews: AppView[] = [
      { kind: "workspace", deviceKey: "SERIAL1", section: "overview" },
      { kind: "audio", filter: "all" },
      { kind: "macros" },
      { kind: "flows" },
      { kind: "settings", section: "devices" },
      { kind: "setup" },
    ];
    for (const view of otherViews) {
      expect(canvasHostState(view)).toEqual({ active: false, hidden: true, inert: true });
    }
  });

  it("falls back to the plain section label for unknown ids", () => {
    expect(workspaceSectionLabel("overview")).toBe("Overview");
    expect(workspaceSectionLabel("custom")).toBe("custom");
    expect(settingsSectionLabel("agents")).toBe("Agents and permissions");
    expect(settingsSectionLabel("custom")).toBe("custom");
  });
});
