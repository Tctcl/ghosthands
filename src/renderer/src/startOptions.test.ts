import { describe, expect, it } from "vitest";
import {
  DEFAULT_START_OPTIONS,
  loadStartOptions,
  resolveStartMode,
  saveStartOptions,
  START_OPTIONS_STORAGE_KEY,
  type StartOptions,
} from "./startOptions.js";

function memoryStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

describe("start options", () => {
  it("defaults to the last used mode and no repeat of the first-run notice", () => {
    expect(loadStartOptions(memoryStorage())).toEqual(DEFAULT_START_OPTIONS);
    expect(loadStartOptions(memoryStorage({ [START_OPTIONS_STORAGE_KEY]: "{ not json" }))).toEqual(DEFAULT_START_OPTIONS);
  });

  it("saves and reloads the chosen start mode and welcome notice", () => {
    const storage = memoryStorage();
    const options: StartOptions = { startMode: "agents", showWelcome: true };
    saveStartOptions(storage, options);
    expect(loadStartOptions(storage)).toEqual(options);
  });

  it("ignores unknown start modes", () => {
    const storage = memoryStorage({
      [START_OPTIONS_STORAGE_KEY]: JSON.stringify({ startMode: "teleport", showWelcome: "yes" }),
    });
    expect(loadStartOptions(storage)).toEqual(DEFAULT_START_OPTIONS);
  });

  it("resolves the start mode within the visible modes", () => {
    expect(resolveStartMode({ startMode: "agents", showWelcome: false }, ["use", "agents"], "use")).toBe("agents");
    expect(resolveStartMode({ startMode: "agents", showWelcome: false }, ["use"], "use")).toBe("use");
    expect(resolveStartMode({ startMode: "last", showWelcome: false }, ["use", "games"], "games")).toBe("games");
    expect(resolveStartMode({ startMode: "last", showWelcome: false }, ["use"], "games")).toBe("use");
  });
});
