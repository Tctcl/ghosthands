import { describe, expect, it } from "vitest";
import {
  DEFAULT_USAGE_SETTINGS,
  isSharingAnything,
  levelForSwitches,
  switchesForLevel,
  usageSettingsSchema,
  usageUiEventSchema,
} from "./index.js";

describe("usage sharing settings", () => {
  it("shares nothing until the user answered", () => {
    expect(isSharingAnything(DEFAULT_USAGE_SETTINGS)).toBe(false);
    expect(isSharingAnything({ ...DEFAULT_USAGE_SETTINGS, categories: switchesForLevel("all") })).toBe(false);
    expect(isSharingAnything({ ...DEFAULT_USAGE_SETTINGS, answered: true })).toBe(false);
    expect(isSharingAnything({ ...DEFAULT_USAGE_SETTINGS, answered: true, categories: switchesForLevel("basics") })).toBe(true);
  });

  it("names the level the switches add up to", () => {
    for (const level of ["all", "basics", "none"] as const) expect(levelForSwitches(switchesForLevel(level))).toBe(level);
    expect(levelForSwitches({ ...switchesForLevel("all"), timeline: false })).toBeUndefined();
  });

  it("accepts only complete settings and known window events", () => {
    expect(usageSettingsSchema.safeParse(DEFAULT_USAGE_SETTINGS).success).toBe(true);
    expect(usageSettingsSchema.safeParse({ ...DEFAULT_USAGE_SETTINGS, name: "x" }).success).toBe(false);
    expect(usageUiEventSchema.safeParse({ kind: "button", control: "pause-all" }).success).toBe(true);
    expect(usageUiEventSchema.safeParse({ kind: "button", control: "Call Anna" }).success).toBe(false);
  });
});
