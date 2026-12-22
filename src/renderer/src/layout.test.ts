import { describe, expect, it } from "vitest";
import {
  DEFAULT_LAYOUT,
  LAYOUT_STORAGE_KEY,
  layoutReducer,
  loadLayout,
  panelsVisible,
  parseLayout,
  saveLayout,
  storedTheme,
} from "./layout";
import type { ModeStorage } from "./modes";

function fakeStorage(initial: Record<string, string> = {}): ModeStorage & { readonly values: Record<string, string> } {
  const values: Record<string, string> = { ...initial };
  return {
    values,
    getItem: (key) => values[key] ?? null,
    setItem: (key, value) => {
      values[key] = value;
    },
  };
}

describe("layout reducer", () => {
  it("starts with panels open, timeline expanded, dark theme and rotation off", () => {
    expect(DEFAULT_LAYOUT).toEqual({
      sidebarCollapsed: false,
      panelHidden: false,
      timelineCollapsed: false,
      rotated: false,
      theme: "dark",
      motion: "system",
    });
    expect(panelsVisible(DEFAULT_LAYOUT)).toEqual({ sidebar: true, panel: true });
  });

  it("collapses the sidebar, hides the mode panel and collapses the timeline", () => {
    let state = layoutReducer(DEFAULT_LAYOUT, { type: "toggle-sidebar" });
    expect(state.sidebarCollapsed).toBe(true);
    expect(panelsVisible(state).sidebar).toBe(false);
    state = layoutReducer(state, { type: "toggle-sidebar" });
    expect(state.sidebarCollapsed).toBe(false);

    state = layoutReducer(state, { type: "toggle-panel" });
    expect(panelsVisible(state).panel).toBe(false);
    state = layoutReducer(state, { type: "set-panel", hidden: false });
    expect(panelsVisible(state).panel).toBe(true);

    state = layoutReducer(state, { type: "toggle-timeline" });
    expect(state.timelineCollapsed).toBe(true);
    state = layoutReducer(state, { type: "set-timeline", collapsed: false });
    expect(state.timelineCollapsed).toBe(false);
  });

  it("rotates and resets the stage, and changes theme and motion", () => {
    let state = layoutReducer(DEFAULT_LAYOUT, { type: "toggle-rotate" });
    expect(state.rotated).toBe(true);
    state = layoutReducer(state, { type: "reset-stage" });
    expect(state.rotated).toBe(false);
    state = layoutReducer(state, { type: "set-theme", theme: "light" });
    state = layoutReducer(state, { type: "set-motion", motion: "reduced" });
    expect(state.theme).toBe("light");
    expect(state.motion).toBe("reduced");
  });
});

describe("layout storage", () => {
  it("persists and reloads the layout", () => {
    const storage = fakeStorage();
    const state = { ...DEFAULT_LAYOUT, sidebarCollapsed: true, panelHidden: true, timelineCollapsed: true, theme: "light" as const };
    saveLayout(storage, state);
    expect(loadLayout(storage)).toEqual(state);
    expect(JSON.parse(storage.values[LAYOUT_STORAGE_KEY] ?? "{}")).toEqual(state);
  });

  it("keeps defaults for missing, malformed or unknown fields", () => {
    expect(parseLayout(null)).toEqual(DEFAULT_LAYOUT);
    expect(parseLayout("nope")).toEqual(DEFAULT_LAYOUT);
    expect(parseLayout("[]")).toEqual(DEFAULT_LAYOUT);
    expect(parseLayout('{"sidebarCollapsed":true,"theme":"neon","motion":"fast"}')).toEqual({
      ...DEFAULT_LAYOUT,
      sidebarCollapsed: true,
    });
    expect(parseLayout('{"panelHidden":"yes","timelineCollapsed":true}')).toEqual({
      ...DEFAULT_LAYOUT,
      timelineCollapsed: true,
    });
  });

  it("survives storage that throws", () => {
    const broken: ModeStorage = {
      getItem: () => {
        throw new Error("unavailable");
      },
      setItem: () => {
        throw new Error("unavailable");
      },
    };
    expect(loadLayout(broken)).toEqual(DEFAULT_LAYOUT);
    expect(() => saveLayout(broken, DEFAULT_LAYOUT)).not.toThrow();
  });

  it("uses the stored theme, otherwise the system preference", () => {
    expect(storedTheme(fakeStorage(), true)).toBe("light");
    expect(storedTheme(fakeStorage(), false)).toBe("dark");
    expect(storedTheme(fakeStorage({ [LAYOUT_STORAGE_KEY]: JSON.stringify({ theme: "dark" }) }), true)).toBe("dark");
    expect(storedTheme(fakeStorage({ [LAYOUT_STORAGE_KEY]: JSON.stringify({ theme: "light" }) }), false)).toBe("light");
  });
});
