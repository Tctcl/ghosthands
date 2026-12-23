import { describe, expect, it } from "vitest";
import { UpdateSettingsStore } from "./settings-store.js";

function load(version: string, text?: string) {
  return new UpdateSettingsStore({ read: () => text, write: () => undefined }, version).load();
}

describe("UpdateSettingsStore", () => {
  it("starts prerelease versions on the preview channel, so they are offered the next one", () => {
    expect(load("0.1.0-alpha.1")).toEqual({ autoCheck: true, channel: "preview" });
    expect(load("0.1.0-alpha.1", "not json")).toEqual({ autoCheck: true, channel: "preview" });
  });

  it("starts final versions on the stable channel", () => {
    expect(load("1.0.0")).toEqual({ autoCheck: true, channel: "stable" });
  });

  it("keeps what the user chose", () => {
    const saved = { autoCheck: false, channel: "stable" };
    expect(load("1.1.0-beta.1", JSON.stringify(saved))).toEqual(saved);
  });

  it("moves a saved stable channel to preview before 1.0, and keeps the other choice", () => {
    const saved = JSON.stringify({ autoCheck: false, channel: "stable" });
    for (const version of ["0.1.0-alpha.2", "1.0.0-beta.1"]) {
      expect(load(version, saved)).toEqual({ autoCheck: false, channel: "preview" });
    }
  });
});
