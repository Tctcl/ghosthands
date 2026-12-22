import { describe, expect, it } from "vitest";
import type { ActivityEntry } from "../../../shared/agents.js";
import type { Device } from "../../../shared/devices.js";
import type { Schedule } from "../../../shared/schedules.js";
import { PRESENCE_MS } from "../presence";
import {
  agentTaskStatus,
  describeLastRun,
  lastMacroRun,
  macroDeviceInfo,
  macroScheduleText,
  runSerialForMacro,
} from "./model";

const NOW = Date.parse("2026-12-22T12:00:00.000Z");

const PIXEL: Device = { serial: "PIXEL7PRO", state: "device", model: "Pixel_7_Pro" };
const OFFLINE: Device = { serial: "OLD", state: "offline", model: "Pixel_4" };

const DAILY: Schedule = {
  id: "11111111-1111-4111-8111-111111111111",
  macroId: "macro-1",
  mode: "daily",
  time: "07:30",
  serials: ["PIXEL7PRO"],
  enabled: true,
};

const INTERVAL: Schedule = {
  id: "22222222-2222-4222-8222-222222222222",
  macroId: "macro-1",
  mode: "interval",
  everyMinutes: 30,
  serials: ["OLD"],
  enabled: true,
};

function entry(
  agentName: string,
  tool: string,
  summary: string,
  secondsAgo: number,
  ok = true,
): ActivityEntry {
  return {
    time: new Date(NOW - secondsAgo * 1000).toISOString(),
    agentName,
    slot: 1,
    actor: agentName === "you" ? "you" : "agent",
    serial: "PIXEL7PRO",
    deviceName: "Pixel 7 Pro",
    tool,
    summary,
    ok,
  };
}

describe("macroScheduleText", () => {
  it("says No schedule when nothing is scheduled", () => {
    expect(macroScheduleText("macro-1", [])).toBe("No schedule");
  });

  it("describes one schedule in plain words", () => {
    expect(macroScheduleText("macro-1", [DAILY])).toBe("Daily at 07:30");
    expect(macroScheduleText("macro-1", [INTERVAL])).toBe("Every 30 minutes");
  });

  it("summarizes more than one schedule", () => {
    expect(macroScheduleText("macro-1", [DAILY, INTERVAL])).toBe("Daily at 07:30 +1 more");
  });
});

describe("macro device helpers", () => {
  it("uses the first scheduled device name for the card chip", () => {
    expect(macroDeviceInfo("macro-1", [DAILY], [PIXEL])).toEqual({
      serial: "PIXEL7PRO",
      label: "Pixel 7 Pro",
    });
    expect(macroDeviceInfo("macro-2", [], [PIXEL])).toEqual({
      serial: undefined,
      label: "Any device",
    });
  });

  it("runs on a ready scheduled device, else any ready device", () => {
    expect(runSerialForMacro("macro-1", [DAILY, INTERVAL], [OFFLINE, PIXEL])).toBe("PIXEL7PRO");
    expect(runSerialForMacro("macro-1", [INTERVAL], [OFFLINE, PIXEL])).toBe("PIXEL7PRO");
    expect(runSerialForMacro("macro-1", [DAILY], [OFFLINE])).toBeUndefined();
  });
});

describe("lastMacroRun", () => {
  it("matches the macro's latest run activity entry", () => {
    const activity = [
      entry("you", "run_macro", "ran macro Morning check", 10),
      entry("you", "run_macro", "ran macro Morning check", 100),
      entry("you", "run_macro", "ran macro Other", 5),
    ];
    expect(lastMacroRun({ name: "Morning check" }, activity)?.time).toBe(
      new Date(NOW - 10_000).toISOString(),
    );
  });

  it("ignores other tools and other macros", () => {
    const activity = [entry("you", "tap", "ran macro Morning check", 10)];
    expect(lastMacroRun({ name: "Morning check" }, activity)).toBeUndefined();
  });

  it("formats relative run times with the result", () => {
    expect(describeLastRun({ time: new Date(NOW - 20_000).toISOString(), ok: true }, NOW)).toBe(
      "just now · ok",
    );
    expect(describeLastRun({ time: new Date(NOW - 5 * 60_000).toISOString(), ok: false }, NOW)).toBe(
      "5 min ago · failed",
    );
    expect(describeLastRun({ time: new Date(NOW - 2 * 3600_000).toISOString(), ok: true }, NOW)).toBe(
      "2 h ago · ok",
    );
    expect(describeLastRun({ time: new Date(NOW - 3 * 86400_000).toISOString(), ok: true }, NOW)).toBe(
      "3 d ago · ok",
    );
  });
});

describe("agentTaskStatus", () => {
  it("is running with the latest task inside the presence window", () => {
    const activity = [
      entry("opencode", "tap", "collected daily rewards", 15),
      entry("opencode", "screenshot", "took a screenshot", 300),
    ];
    expect(agentTaskStatus("opencode", activity, NOW)).toEqual({
      running: true,
      status: "Running",
      task: "Collected daily rewards on Pixel 7 Pro",
    });
  });

  it("is idle with no task when the agent has no recent activity", () => {
    const activity = [entry("opencode", "tap", "collected rewards", PRESENCE_MS / 1000 + 5)];
    expect(agentTaskStatus("opencode", activity, NOW)).toEqual({
      running: false,
      status: "Idle",
      task: "No task running",
    });
    expect(agentTaskStatus("claude-code", [], NOW)).toEqual({
      running: false,
      status: "Idle",
      task: "No task running",
    });
  });

  it("ignores the user's own activity and other agents", () => {
    const activity = [
      entry("you", "tap", "pressed Home", 5),
      entry("claude-code", "tap", "pressed Back", 5),
    ];
    expect(agentTaskStatus("opencode", activity, NOW).running).toBe(false);
  });
});
