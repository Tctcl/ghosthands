import { describe, expect, it } from "vitest";
import type { AcpSessionSnapshot } from "../../../shared/acp.js";
import type { Device } from "../../../shared/devices.js";
import { isActiveStatus, normalizedSlot, resolvePanels, slotColor, slotName, statusLabel, taskProgress } from "./task";

function session(overrides: Partial<AcpSessionSnapshot> = {}): AcpSessionSnapshot {
  return {
    sessionId: "session-1",
    agentId: "opencode",
    agentName: "OpenCode",
    tokenName: "opencode",
    slot: 1,
    turn: 1,
    status: "running",
    request: "Collect daily rewards",
    plan: [],
    toolCalls: [],
    panels: [],
    ...overrides,
  };
}

const DEVICES: readonly Device[] = [
  { serial: "emulator-5554", state: "device", model: "Pixel_7_Pro" },
  { serial: "R58M123", state: "device", model: "SM_S911B" },
];

describe("task progress", () => {
  it("derives step, percentage and current step from plan updates", () => {
    const progress = taskProgress(
      session({
        plan: [
          { content: "Read the screen", priority: "high", status: "completed" },
          { content: "Collect rewards", priority: "high", status: "in_progress" },
          { content: "Check the mailbox", priority: "medium", status: "pending" },
          { content: "Return home", priority: "low", status: "pending" },
        ],
      }),
    );
    expect(progress).toMatchObject({
      step: 2,
      total: 4,
      percent: 50,
      statusText: "Collect rewards",
    });
    expect(progress.currentStep?.content).toBe("Collect rewards");
  });

  it("falls back to the latest tool call and then a plain working message", () => {
    expect(
      taskProgress(
        session({
          toolCalls: [
            { toolCallId: "a", title: "List devices", status: "completed" },
            { toolCallId: "b", title: "Take a screenshot", status: "in_progress" },
          ],
        }),
      ).statusText,
    ).toBe("Take a screenshot");
    expect(taskProgress(session()).statusText).toBe("Working on it");
    expect(taskProgress(session()).percent).toBe(0);
  });

  it("reports terminal states and fills the bar when done", () => {
    expect(taskProgress(session({ status: "done", plan: [
      { content: "One", priority: "high", status: "completed" },
      { content: "Two", priority: "high", status: "completed" },
    ] }))).toMatchObject({ percent: 100, step: 2, total: 2, statusText: "Done" });
    expect(taskProgress(session({ status: "stopped" })).statusText).toBe("Stopped");
    expect(taskProgress(session({ status: "cancelled" })).statusText).toBe("Cancelled");
    expect(taskProgress(session({ status: "error", error: "The agent process exited before finishing." })).statusText).toBe(
      "The agent process exited before finishing.",
    );
    expect(taskProgress(session({ status: "done" }))).toMatchObject({ percent: 100, total: 0, step: 0 });
    expect(taskProgress(session({ status: "starting" })).statusText).toBe("Starting the agent");
    expect(taskProgress(session({ status: "cancelling", plan: [
      { content: "Collect rewards", priority: "high", status: "in_progress" },
    ] })).statusText).toBe("Collect rewards");
  });
});

describe("panel chips", () => {
  it("maps serials, names, titles and rooms to readable panel labels", () => {
    expect(
      resolvePanels(
        session({
          panels: ["emulator-5554", "main", "room-1", "R58M123"],
          toolCalls: [{ toolCallId: "t", title: "Tap on Pixel 7 Pro", status: "completed" }],
        }),
        DEVICES,
      ),
    ).toEqual(["Pixel 7 Pro", "SM S911B", "Virtual display 1"]);
  });

  it("drops empty and PC tokens and keeps unknown device names", () => {
    expect(
      resolvePanels(session({ panels: ["", "main", "pc", "this pc", "Pixel 8"] }), DEVICES),
    ).toEqual(["Pixel 8"]);
    expect(resolvePanels(session({ panels: ["room-2"] }), [])).toEqual(["Virtual display 2"]);
  });
});

describe("slots and labels", () => {
  it("clamps colour slots to four agent colours", () => {
    expect([1, 2, 3, 4, 5, 0].map(normalizedSlot)).toEqual([1, 2, 3, 4, 1, 4]);
    expect(slotName(1)).toBe("Teal");
    expect(slotName(2)).toBe("Amber");
    expect(slotName(99)).toBe("Pink");
    expect(slotColor(4)).toBe("var(--agent-4)");
  });

  it("labels statuses and active states", () => {
    expect(isActiveStatus("running")).toBe(true);
    expect(isActiveStatus("done")).toBe(false);
    expect(statusLabel("cancelling")).toBe("Stopping");
    expect(statusLabel("cancelled")).toBe("Cancelled");
  });
});
