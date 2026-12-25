import { describe, expect, it } from "vitest";
import {
  DEFAULT_LAYOUT,
  LAYOUT_STORAGE_KEY,
  layoutReducer,
  loadLayout,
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
  it("starts with panels and activity open, dark theme and rotation off", () => {
    expect(DEFAULT_LAYOUT).toEqual({
      panelHidden: false,
      activityView: "full",
      rotated: false,
      theme: "dark",
      motion: "system",
    });
  });

  it("hides the mode panel and shrinks the activity list", () => {
    let state = layoutReducer(DEFAULT_LAYOUT, { type: "toggle-panel" });
    expect(state.panelHidden).toBe(true);
    state = layoutReducer(state, { type: "set-panel", hidden: false });
    expect(state.panelHidden).toBe(false);

    state = layoutReducer(state, { type: "set-activity", view: "minimal" });
    expect(state.activityView).toBe("minimal");
    state = layoutReducer(state, { type: "set-activity", view: "hidden" });
    expect(state.activityView).toBe("hidden");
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
    const state = { ...DEFAULT_LAYOUT, panelHidden: true, activityView: "hidden" as const, theme: "light" as const };
    saveLayout(storage, state);
    expect(loadLayout(storage)).toEqual(state);
    expect(JSON.parse(storage.values[LAYOUT_STORAGE_KEY] ?? "{}")).toEqual(state);
  });

  it("keeps defaults for missing, malformed or unknown fields", () => {
    expect(parseLayout(null)).toEqual(DEFAULT_LAYOUT);
    expect(parseLayout("nope")).toEqual(DEFAULT_LAYOUT);
    expect(parseLayout("[]")).toEqual(DEFAULT_LAYOUT);
    expect(parseLayout('{"sidebarCollapsed":true,"theme":"neon","motion":"fast"}')).toEqual(DEFAULT_LAYOUT);
    expect(parseLayout('{"panelHidden":"yes","timelineCollapsed":true}')).toEqual({
      ...DEFAULT_LAYOUT,
      activityView: "minimal",
    });
    expect(parseLayout('{"activityView":"sideways"}')).toEqual(DEFAULT_LAYOUT);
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
