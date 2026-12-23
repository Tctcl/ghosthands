import { describe, expect, it } from "vitest";
import { NotificationPlanner, NOTIFICATION_INTERVAL_MS } from "./notifications.js";

const ALICE = { id: "p1", agentName: "alice", deviceName: "Pixel 8" };
const BOB = { id: "p2", agentName: "bob", deviceName: "Pixel 8" };
const CAROL = { id: "p3", agentName: "carol", deviceName: "Pixel 8" };
const DAVE = { id: "p4", agentName: "dave", deviceName: "Pixel 8" };

describe("NotificationPlanner", () => {
  it("notifies an unfocused request once with the agent and device", () => {
    const planner = new NotificationPlanner();
    const message = planner.requestOpened(ALICE, { focused: false, now: 1_000 });
    expect(message).toEqual({
      title: "alice wants to use Pixel 8",
      body: "Open Ghosthands to answer.",
      requestId: "p1",
    });
    expect(planner.requestOpened(ALICE, { focused: false, now: 2_000 })).toBeUndefined();
    expect(planner.pendingCount()).toBe(0);
  });

  it("does not notify a request that opens while a window is focused", () => {
    const planner = new NotificationPlanner();
    expect(planner.requestOpened(ALICE, { focused: true, now: 1_000 })).toBeUndefined();
    expect(planner.nextFlushAt(1_000)).toBeUndefined();
  });

  it("waits five seconds before notifying a further request", () => {
    const planner = new NotificationPlanner();
    expect(planner.requestOpened(ALICE, { focused: false, now: 0 })?.title).toBe(
      "alice wants to use Pixel 8",
    );
    expect(planner.requestOpened(BOB, { focused: false, now: 1_000 })).toBeUndefined();
    expect(planner.nextFlushAt(1_000)).toBe(NOTIFICATION_INTERVAL_MS);
    expect(planner.flush(NOTIFICATION_INTERVAL_MS - 1)).toBeUndefined();
    expect(planner.flush(NOTIFICATION_INTERVAL_MS)).toEqual({
      title: "bob wants to use Pixel 8",
      body: "Open Ghosthands to answer.",
      requestId: "p2",
    });
    expect(planner.nextFlushAt(NOTIFICATION_INTERVAL_MS)).toBeUndefined();
  });

  it("combines further requests into one count", () => {
    const planner = new NotificationPlanner();
    expect(planner.requestOpened(ALICE, { focused: false, now: 0 })?.title).toBe(
      "alice wants to use Pixel 8",
    );
    expect(planner.requestOpened(BOB, { focused: false, now: 1_000 })).toBeUndefined();
    expect(planner.requestOpened(CAROL, { focused: false, now: 2_000 })).toBeUndefined();
    expect(planner.requestOpened(DAVE, { focused: false, now: 3_000 })).toBeUndefined();
    expect(planner.flush(NOTIFICATION_INTERVAL_MS - 1)).toBeUndefined();
    expect(planner.flush(NOTIFICATION_INTERVAL_MS)).toEqual({
      title: "3 requests are waiting",
      body: "Open Ghosthands to answer.",
    });
    expect(planner.flush(NOTIFICATION_INTERVAL_MS + 6_000)).toBeUndefined();
  });

  it("drops a closed queued request from the combined count", () => {
    const planner = new NotificationPlanner();
    planner.requestOpened(ALICE, { focused: false, now: 0 });
    planner.requestOpened(BOB, { focused: false, now: 1_000 });
    planner.requestOpened(CAROL, { focused: false, now: 2_000 });
    planner.requestClosed(BOB.id);
    expect(planner.flush(NOTIFICATION_INTERVAL_MS)?.title).toBe("carol wants to use Pixel 8");
  });

  it("clears queued notifications when a window gains focus", () => {
    const planner = new NotificationPlanner();
    planner.requestOpened(ALICE, { focused: false, now: 0 });
    planner.requestOpened(BOB, { focused: false, now: 1_000 });
    expect(planner.nextFlushAt(1_000)).toBe(NOTIFICATION_INTERVAL_MS);
    planner.focusGained();
    expect(planner.nextFlushAt(1_000)).toBeUndefined();
    expect(planner.flush(NOTIFICATION_INTERVAL_MS + 1_000)).toBeUndefined();
  });

  it("keeps one notification per request across a later unfocused open", () => {
    const planner = new NotificationPlanner();
    planner.requestOpened(ALICE, { focused: false, now: 0 });
    expect(planner.requestOpened(ALICE, { focused: false, now: 10_000 })).toBeUndefined();
  });

  it("says that an agent has a question without showing the question", () => {
    const planner = new NotificationPlanner();
    const message = planner.requestOpened(
      { id: "q1", agentName: "claude-code", deviceName: "this PC", question: true },
      { focused: false, now: 0 },
    );
    expect(message?.title).toBe("claude-code has a question for you");
  });
});
