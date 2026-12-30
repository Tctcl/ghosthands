import { describe, expect, it } from "vitest";
import type { CanvasPanel } from "../canvas/layout";
import { appScreenRef, browserScreenRef, type ScreenRef } from "../canvas/screens";
import { emptySessionPanels, updateSessionPanels, type SessionPanelsState } from "./useSessionPanels";

const browser = browserScreenRef({ id: "browser-1", name: "Browser 1" });
const own = browserScreenRef({ id: "browser-2", name: "Browser 2", own: "chrome" });
const app = appScreenRef({ id: "app-1", name: "notepad.exe" });

function panel(id: string, screen: ScreenRef): CanvasPanel {
  return { id, screen, rect: { x: 0, y: 0, w: 2, h: 2 }, pinned: false };
}

function upsert(state: SessionPanelsState, screen: ScreenRef, panels: readonly CanvasPanel[] = []): ReturnType<typeof updateSessionPanels> {
  return updateSessionPanels({ state, change: { kind: "upsert", screen }, panels });
}

function room(state: SessionPanelsState, panels: readonly CanvasPanel[], switched = false): ReturnType<typeof updateSessionPanels> {
  return updateSessionPanels({ state, change: { kind: "room" }, panels, switched });
}

function closed(state: SessionPanelsState, screenId: string, panels: readonly CanvasPanel[]): ReturnType<typeof updateSessionPanels> {
  return updateSessionPanels({ state, change: { kind: "closed", screenId }, panels });
}

describe("panels of open browsers and apps", () => {
  it("adds a panel for each browser and app that opens", () => {
    const first = upsert(emptySessionPanels(), browser);
    expect(first.effects).toEqual([{ kind: "add", screen: browser }]);

    const second = upsert(first.state, own);
    expect(second.effects).toEqual([{ kind: "add", screen: own }]);

    const third = upsert(second.state, app);
    expect(third.effects).toEqual([{ kind: "add", screen: app }]);
    expect([...third.state.open.values()].map((screen) => screen.id)).toEqual([browser.id, own.id, app.id]);
  });

  it("does not add the same panel twice before the room shows it", () => {
    const first = upsert(emptySessionPanels(), browser);
    const again = upsert(first.state, browser);
    expect(again.effects).toEqual([]);
  });
});

describe("switching rooms", () => {
  it("puts the open session panels in the new room", () => {
    let result = upsert(emptySessionPanels(), browser);
    result = room(result.state, [panel("panel-1", browser)]);
    expect(result.state.present.has(browser.id)).toBe(true);

    const switched = room(result.state, [], true);
    expect(switched.effects).toEqual([{ kind: "add", screen: browser }]);
    expect(switched.state.taken.size).toBe(0);
    expect(switched.state.present.size).toBe(0);
  });

  it("sees the panels in the new room once they are there, without adding them again", () => {
    let result = upsert(emptySessionPanels(), browser);
    result = room(result.state, [panel("panel-1", browser)]);
    result = room(result.state, [], true);
    const inNewRoom = room(result.state, [panel("panel-2", browser)]);
    expect(inNewRoom.effects).toEqual([]);
    expect(inNewRoom.state.present.has(browser.id)).toBe(true);
  });
});

describe("a panel removed by the user", () => {
  it("closes the browser so the panel does not come back by itself", () => {
    let result = upsert(emptySessionPanels(), browser);
    result = room(result.state, [panel("panel-1", browser)]);
    const removed = room(result.state, []);
    expect(removed.effects).toEqual([{ kind: "close", screen: browser }]);
    expect(removed.state.taken.has(browser.id)).toBe(true);

    // The browser is still open for a moment, but the panel must not be added again.
    const again = upsert(removed.state, browser);
    expect(again.effects).toEqual([]);
  });

  it("starts fresh when a new browser gets the same id later", () => {
    let result = upsert(emptySessionPanels(), browser);
    result = room(result.state, [panel("panel-1", browser)]);
    result = room(result.state, []);
    result = closed(result.state, browser.id, []);
    expect(result.state.taken.has(browser.id)).toBe(false);
    const reopened = upsert(result.state, browser);
    expect(reopened.effects).toEqual([{ kind: "add", screen: browser }]);
  });

  it("closes an app the same way", () => {
    let result = upsert(emptySessionPanels(), app);
    result = room(result.state, [panel("panel-1", app)]);
    const removed = room(result.state, []);
    expect(removed.effects).toEqual([{ kind: "close", screen: app }]);
  });
});

describe("a session that closes", () => {
  it("removes its panel", () => {
    let result = upsert(emptySessionPanels(), browser);
    result = room(result.state, [panel("panel-1", browser)]);
    const after = closed(result.state, browser.id, [panel("panel-1", browser)]);
    expect(after.effects).toEqual([{ kind: "remove", panelId: "panel-1" }]);
    expect(after.state.open.has(browser.id)).toBe(false);
  });

  it("removes a panel left behind in a room when its session is gone", () => {
    const result = room(emptySessionPanels(), [panel("panel-1", app)]);
    expect(result.effects).toEqual([{ kind: "remove", panelId: "panel-1" }]);
  });
});
