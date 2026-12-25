import { describe, expect, it, vi } from "vitest";
import type { AgentsEvent, AgentsState } from "../shared/agents.js";
import { LiveView } from "./live-view.js";

const MINUTE = 60_000;
const agent = { nickname: "codex" };
const stateEvent = (state: { connected?: readonly unknown[]; paused?: boolean; runningRules?: readonly unknown[] }): AgentsEvent => ({
  kind: "state",
  state: { connected: [], paused: false, ...state } as unknown as AgentsState,
});
const step = { kind: "activity", entry: {} } as unknown as AgentsEvent;
const asks = { kind: "permission", prompt: { id: "p" } } as unknown as AgentsEvent;

function setup() {
  const clock = { now: 0, media: false };
  const deps = {
    show: vi.fn<() => void>(),
    hide: vi.fn<() => void>(),
    destroy: vi.fn<() => void>(),
    showMain: vi.fn<() => void>(),
    setPaused: vi.fn<(paused: boolean) => void>(),
    mediaInUse: () => clock.media,
    quit: vi.fn<() => void>(),
    now: () => clock.now,
  };
  const view = new LiveView(deps);
  view.handle(stateEvent({ connected: [agent] }));
  return { view, deps, clock };
}

describe("LiveView", () => {
  it("comes up for a step or a question about permission, once", () => {
    const { view, deps } = setup();
    expect(deps.show).not.toHaveBeenCalled();
    view.handle(asks);
    view.handle(step);
    expect(deps.show).toHaveBeenCalledTimes(1);
  });

  it("goes away when it is quiet and returns with the next step", () => {
    const { view, deps, clock } = setup();
    view.handle(step);
    clock.now = 2 * MINUTE;
    view.tick();
    expect(deps.hide).toHaveBeenCalledTimes(1);
    view.handle(step);
    expect(deps.show).toHaveBeenCalledTimes(2);
  });

  it("stays while something goes on by itself", () => {
    const { view, deps, clock } = setup();
    view.handle(step);
    view.handle(stateEvent({ connected: [agent], runningRules: [{}] }));
    clock.now = 10 * MINUTE;
    view.tick();
    view.handle(stateEvent({ connected: [agent] }));
    clock.media = true;
    clock.now = 20 * MINUTE;
    view.tick();
    expect(deps.hide).not.toHaveBeenCalled();
  });

  it("pauses every agent when the user closes it, and returns after resuming", () => {
    const { view, deps } = setup();
    view.handle(step);
    view.closedByUser();
    expect(deps.setPaused).toHaveBeenCalledWith(true);
    view.handle(stateEvent({ connected: [agent], paused: true }));
    view.handle(step);
    expect(deps.show).toHaveBeenCalledTimes(1);
    view.handle(stateEvent({ connected: [agent] }));
    view.handle(step);
    expect(deps.show).toHaveBeenCalledTimes(2);
  });

  it("ends the app some time after the last agent left, but not while one is connected", () => {
    const { view, deps, clock } = setup();
    clock.now = 60 * MINUTE;
    view.tick();
    expect(deps.quit).not.toHaveBeenCalled();
    view.handle(stateEvent({}));
    clock.now += 4 * MINUTE;
    view.tick();
    expect(deps.quit).not.toHaveBeenCalled();
    clock.now += MINUTE;
    view.tick();
    expect(deps.quit).toHaveBeenCalledTimes(1);
  });

  it("is over once the full app is open", () => {
    const { view, deps, clock } = setup();
    view.mainShown();
    view.handle(step);
    view.handle(stateEvent({}));
    clock.now = 60 * MINUTE;
    view.tick();
    expect(deps.destroy).toHaveBeenCalledTimes(1);
    expect(deps.show).not.toHaveBeenCalled();
    expect(deps.quit).not.toHaveBeenCalled();
  });
});
