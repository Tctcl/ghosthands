import { describe, expect, it } from "vitest";
import type { ActivityEntry } from "../../../shared/agents.js";
import { formatEvidenceTime, pictureNavigation, picturesForAgent } from "./model";

function entry(overrides: Partial<ActivityEntry> & { readonly id: string; readonly time: string }): ActivityEntry {
  return {
    agentName: "claude-code",
    slot: 1,
    actor: "agent",
    serial: "SERIAL1",
    deviceName: "Pixel 8",
    tool: "screenshot",
    summary: "took a screenshot",
    ok: true,
    hasPicture: true,
    ...overrides,
  };
}

describe("timeline picture navigation", () => {
  const older = entry({ id: "older", time: "2026-12-23T10:00:00.000Z" });
  const middle = entry({ id: "middle", time: "2026-12-23T10:01:00.000Z" });
  const newer = entry({ id: "newer", time: "2026-12-23T10:02:00.000Z" });
  const otherAgent = entry({ id: "other", time: "2026-12-23T10:01:30.000Z", agentName: "other-agent", slot: 2 });
  const noPicture = entry({ id: "no-picture", time: "2026-12-23T10:01:15.000Z", hasPicture: false });
  const activity = [newer, otherAgent, middle, noPicture, older];

  it("lists only the same agent's pictures, oldest first", () => {
    expect(picturesForAgent(activity, middle).map((item) => item.id)).toEqual(["older", "middle", "newer"]);
    expect(picturesForAgent(activity, otherAgent).map((item) => item.id)).toEqual(["other"]);
  });

  it("finds previous and next through that agent's pictures", () => {
    expect(pictureNavigation(activity, older)).toEqual({ next: middle, position: 1, total: 3 });
    expect(pictureNavigation(activity, middle)).toEqual({ previous: older, next: newer, position: 2, total: 3 });
    expect(pictureNavigation(activity, newer)).toEqual({ previous: middle, position: 3, total: 3 });
  });

  it("keeps an unknown current entry without navigation", () => {
    const absent = entry({ id: "absent", time: "2026-12-23T10:05:00.000Z" });
    expect(pictureNavigation(activity, absent)).toEqual({ position: 0, total: 3 });
  });
});

describe("picture time", () => {
  it("formats a valid time and leaves an invalid one as it is", () => {
    expect(formatEvidenceTime("2026-12-23T10:00:00.000Z")).not.toBe("");
    expect(formatEvidenceTime("not a date")).toBe("not a date");
  });
});
