import { describe, expect, it } from "vitest";
import {
  ADVANCED_MODES,
  FIRST_RUN_TEXT,
  fallbackMode,
  loadVisibleModes,
  loadWelcomeSeen,
  markWelcomeSeen,
  modeForShortcut,
  MODE_VISIBILITY_STORAGE_KEY,
  parseVisibleModes,
  saveVisibleModes,
  toggleVisibleMode,
  visibleModes,
  WELCOME_STORAGE_KEY,
} from "./disclosure";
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

describe("progressive disclosure", () => {
  it("shows only Use by default and covers every advanced mode", () => {
    expect(parseVisibleModes(null)).toEqual(["use"]);
    expect(loadVisibleModes(fakeStorage())).toEqual(["use"]);
    expect([...ADVANCED_MODES].toSorted()).toEqual(["agents", "camera", "games", "many", "rescue"]);
    expect(FIRST_RUN_TEXT.toLowerCase()).toContain("free");
    expect(FIRST_RUN_TEXT.toLowerCase()).toContain("open source");
    expect(FIRST_RUN_TEXT.toLowerCase()).toContain("no account");
  });

  it("reveals modes one at a time, keeps Use, and remembers them", () => {
    let modes = toggleVisibleMode(["use"], "agents");
    expect(modes).toEqual(["use", "agents"]);
    modes = toggleVisibleMode(modes, "camera");
    expect(modes).toEqual(["use", "agents", "camera"]);
    modes = toggleVisibleMode(modes, "agents");
    expect(modes).toEqual(["use", "camera"]);
    expect(toggleVisibleMode(modes, "use")).toEqual(["use", "camera"]);

    const storage = fakeStorage();
    saveVisibleModes(storage, ["many", "games", "use"]);
    expect(storage.values[MODE_VISIBILITY_STORAGE_KEY]).toBe('["use","games","many"]');
    expect(loadVisibleModes(storage)).toEqual(["use", "games", "many"]);
  });

  it("handles corrupt storage, unknown modes and duplicate ids", () => {
    expect(parseVisibleModes("not json")).toEqual(["use"]);
    expect(parseVisibleModes("{}")).toEqual(["use"]);
    expect(parseVisibleModes('["agents","agents","grid","nope"]')).toEqual(["use", "agents"]);
    expect(parseVisibleModes('["many","agents"]')).toEqual(["use", "agents", "many"]);
    const broken: ModeStorage = {
      getItem: () => {
        throw new Error("unavailable");
      },
      setItem: () => {
        throw new Error("unavailable");
      },
    };
    expect(loadVisibleModes(broken)).toEqual(["use"]);
    expect(() => saveVisibleModes(broken, ["use", "games"])).not.toThrow();
  });

  it("maps shortcuts to visible modes and falls back to Use", () => {
    const visible = visibleModes(["use", "games", "rescue"]);
    expect(modeForShortcut(visible, 0)).toBe("use");
    expect(modeForShortcut(visible, 1)).toBe("games");
    expect(modeForShortcut(visible, 2)).toBe("rescue");
    expect(modeForShortcut(visible, 3)).toBeUndefined();
    expect(fallbackMode(visible)).toBe("use");
  });

  it("remembers the first-run notice", () => {
    const storage = fakeStorage();
    expect(loadWelcomeSeen(storage)).toBe(false);
    markWelcomeSeen(storage);
    expect(storage.values[WELCOME_STORAGE_KEY]).toBe("1");
    expect(loadWelcomeSeen(storage)).toBe(true);
    const broken: ModeStorage = {
      getItem: () => {
        throw new Error("unavailable");
      },
      setItem: () => {
        throw new Error("unavailable");
      },
    };
    expect(loadWelcomeSeen(broken)).toBe(false);
    expect(() => markWelcomeSeen(broken)).not.toThrow();
  });
});
