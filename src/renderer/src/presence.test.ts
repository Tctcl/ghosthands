import { describe, expect, it } from "vitest";
import type { ActivityEntry } from "../../shared/agents.js";
import { presenceOn, PRESENCE_MS } from "./presence";

const NOW = Date.parse("2026-12-21T12:00:00.000Z");

function entry(agentName: string, serial: string, secondsAgo: number, summary = "tapped"): ActivityEntry {
  return {
    time: new Date(NOW - secondsAgo * 1000).toISOString(),
    agentName,
    slot: 1,
    serial,
    deviceName: "Pixel 8",
    tool: "tap",
    summary,
    ok: true,
  };
}

describe("presenceOn", () => {
  it("returns one entry per agent, newest first", () => {
    const activity = [
      entry("claude-code", "SERIAL1", 5, "second tap"),
      entry("codex", "SERIAL1", 10),
      entry("claude-code", "SERIAL1", 20, "first tap"),
    ];
    expect(presenceOn("SERIAL1", activity, NOW).map((item) => [item.agentName, item.summary])).toEqual([
      ["claude-code", "second tap"],
      ["codex", "tapped"],
    ]);
  });

  it("ignores other devices", () => {
    const activity = [entry("claude-code", "SERIAL2", 5)];
    expect(presenceOn("SERIAL1", activity, NOW)).toEqual([]);
  });

  it("drops agents that have been idle longer than the presence window", () => {
    const activity = [
      entry("old-agent", "SERIAL1", PRESENCE_MS / 1000 + 1),
      entry("current-agent", "SERIAL1", PRESENCE_MS / 1000),
    ];
    expect(presenceOn("SERIAL1", activity, NOW).map((item) => item.agentName)).toEqual(["current-agent"]);
  });

  it("returns nothing for an empty activity list", () => {
    expect(presenceOn("SERIAL1", [], NOW)).toEqual([]);
  });
});
