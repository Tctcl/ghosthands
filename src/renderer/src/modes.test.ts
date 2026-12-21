import { describe, expect, it } from "vitest";
import { DEFAULT_MODE, loadMode, MODE_STORAGE_KEY, MODES, parseMode, saveMode, type ModeStorage } from "./modes";

describe("parseMode", () => {
  it("accepts every mode in the switch", () => {
    for (const mode of MODES) {
      expect(parseMode(mode.id)).toBe(mode.id);
    }
  });

  it("falls back to Use when the value is missing or unknown", () => {
    expect(parseMode(null)).toBe(DEFAULT_MODE);
    expect(parseMode(undefined)).toBe(DEFAULT_MODE);
    expect(parseMode("")).toBe(DEFAULT_MODE);
    expect(parseMode("Camera")).toBe(DEFAULT_MODE);
    expect(parseMode("camera-and-audio")).toBe(DEFAULT_MODE);
    expect(parseMode("grid")).toBe(DEFAULT_MODE);
  });
});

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

describe("mode storage", () => {
  it("loads a remembered mode", () => {
    expect(loadMode(fakeStorage({ [MODE_STORAGE_KEY]: "use" }))).toBe("use");
  });

  it("loads Use when nothing is stored", () => {
    expect(loadMode(fakeStorage())).toBe("use");
  });

  it("saves the chosen mode under the storage key", () => {
    const storage = fakeStorage();
    saveMode(storage, "camera");
    expect(storage.values[MODE_STORAGE_KEY]).toBe("camera");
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
    expect(loadMode(broken)).toBe("use");
    expect(() => saveMode(broken, "games")).not.toThrow();
  });
});
