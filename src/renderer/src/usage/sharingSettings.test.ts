import { describe, expect, it } from "vitest";
import {
  DEFAULT_USAGE_SETTINGS,
  isSharingAnything,
  switchesForLevel,
  type UsageSettings,
} from "../../../shared/usage/index.js";
import {
  SHARING_GROUPS,
  SHARING_INTERVALS,
  SHARING_LEVELS,
  canChooseInterval,
  deleteWarning,
  lastSentText,
  selectedLevel,
  settingsForGroup,
  settingsForInterval,
  settingsForLevel,
  sharedRunsText,
} from "./sharingSettings";

const ANSWERED: UsageSettings = { ...DEFAULT_USAGE_SETTINGS, answered: true, categories: switchesForLevel("basics") };

describe("sharing levels", () => {
  it("offers the three levels in order, with their sentences", () => {
    expect(SHARING_LEVELS.map((option) => option.level)).toEqual(["all", "basics", "none"]);
    for (const option of SHARING_LEVELS) {
      expect(option.label.length).toBeGreaterThan(0);
      expect(option.description.length).toBeGreaterThan(0);
    }
  });

  it("answers the question and sets the switches of the level", () => {
    const next = settingsForLevel(DEFAULT_USAGE_SETTINGS, "all");
    expect(next.answered).toBe(true);
    expect(next.categories).toEqual(switchesForLevel("all"));
    expect(next.interval).toBe(DEFAULT_USAGE_SETTINGS.interval);
  });

  it("shows the level the switches add up to, or none when the user mixed groups", () => {
    expect(selectedLevel(ANSWERED)).toBe("basics");
    expect(selectedLevel(settingsForGroup(ANSWERED, "timeline", true))).toBeUndefined();
    expect(selectedLevel(settingsForLevel(ANSWERED, "none"))).toBe("none");
  });
});

describe("sharing groups", () => {
  it("lists the six groups, each with a label and a sentence", () => {
    expect(SHARING_GROUPS.map((group) => group.id)).toEqual([
      "basics",
      "phones",
      "problems",
      "features",
      "agents",
      "timeline",
    ]);
    for (const group of SHARING_GROUPS) expect(group.description.endsWith(".")).toBe(true);
  });

  it("switches one group and answers the question", () => {
    const next = settingsForGroup(DEFAULT_USAGE_SETTINGS, "agents", true);
    expect(next.answered).toBe(true);
    expect(next.categories.agents).toBe(true);
    expect(next.categories.basics).toBe(false);
    expect(isSharingAnything(next)).toBe(true);
    expect(isSharingAnything(settingsForGroup(next, "agents", false))).toBe(false);
  });
});

describe("send interval", () => {
  it("can only be chosen while something is shared", () => {
    expect(SHARING_INTERVALS.map((option) => option.interval)).toEqual(["5min", "hourly", "on-close"]);
    expect(canChooseInterval(DEFAULT_USAGE_SETTINGS)).toBe(false);
    expect(canChooseInterval(ANSWERED)).toBe(true);
  });

  it("saves the new interval and answers the question", () => {
    const next = settingsForInterval(DEFAULT_USAGE_SETTINGS, "hourly");
    expect(next.interval).toBe("hourly");
    expect(next.answered).toBe(true);
    expect(next.categories).toEqual(DEFAULT_USAGE_SETTINGS.categories);
  });
});

describe("shared runs text", () => {
  it("counts runs in plain words", () => {
    expect(sharedRunsText(1)).toBe("1 app run");
    expect(sharedRunsText(0)).toBe("0 app runs");
    expect(sharedRunsText(12)).toBe("12 app runs");
  });

  it("states the count and that deleting cannot be undone", () => {
    expect(deleteWarning(3)).toBe("This deletes 3 app runs from the server. It can't be undone.");
    expect(deleteWarning(1)).toContain("1 app run ");
  });

  it("says when the last send happened, or that nothing was sent", () => {
    expect(lastSentText(undefined)).toBe("Nothing sent since Ghosthands opened.");
    expect(lastSentText("not a date")).toBe("Nothing sent since Ghosthands opened.");
    expect(lastSentText("2026-12-20T10:00:00.000Z", "en-US")).toMatch(/^Last sent .+\.$/);
  });
});
