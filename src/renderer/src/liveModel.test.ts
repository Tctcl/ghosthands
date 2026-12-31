import { describe, expect, it } from "vitest";
import type { AgentAction, AgentsEvent } from "../../shared/agents.js";
import type { OpenBrowser } from "../../shared/browsers.js";
import type { OpenApp } from "../../shared/desktops.js";
import type { Device } from "../../shared/devices.js";
import {
  EMPTY_LIVE_TEXT,
  INITIAL_LIVE_MODEL,
  closedLiveText,
  isAboutStage,
  liveDeviceForAction,
  liveDeviceTitle,
  liveReducer,
  phoneDevice,
  type LiveModel,
} from "./liveModel";

const browser: OpenBrowser = {
  id: "browser-1",
  name: "Browser 1",
  agentName: "anna",
  slot: 1,
  site: "wikipedia.org",
};

const app: OpenApp = {
  id: "app-1",
  name: "notepad.exe",
  title: "Notes",
  agentName: "anna",
  slot: 1,
};

function action(change: Partial<AgentAction> = {}): AgentAction {
  return {
    serial: "PIXEL",
    agentName: "anna",
    slot: 1,
    kind: "tap",
    points: [{ x: 10, y: 20 }],
    durationMs: 100,
    ...change,
  };
}

function follow(event: AgentsEvent, model: LiveModel = INITIAL_LIVE_MODEL): LiveModel {
  return liveReducer(model, { kind: "agents", event });
}

describe("the live view's device", () => {
  it("follows the device of the latest step: phone, browser or program", () => {
    expect(liveDeviceForAction(action())).toEqual(phoneDevice("PIXEL"));
    expect(liveDeviceForAction(action({ display: "room-1" }))).toEqual(phoneDevice("PIXEL", "room-1"));
    expect(liveDeviceForAction(action({ serial: "browser-1" }))).toEqual({ kind: "browser", id: "browser-1" });
    expect(liveDeviceForAction(action({ serial: "app-1" }))).toEqual({ kind: "app", id: "app-1" });
  });

  it("switches stage with each new step and clears the closed notice", () => {
    const phone = follow({ kind: "openScreen", serial: "PIXEL", display: "main" });
    expect(phone.stage).toEqual(phoneDevice("PIXEL"));
    const onBrowser = follow({ kind: "action", action: action({ serial: "browser-1" }) }, phone);
    expect(onBrowser.stage).toEqual({ kind: "browser", id: "browser-1" });
    const onApp = follow({ kind: "action", action: action({ serial: "app-1" }) }, onBrowser);
    expect(onApp.stage).toEqual({ kind: "app", id: "app-1" });
  });

  it("follows a browser or a program when an agent opens one", () => {
    const opened = liveReducer(INITIAL_LIVE_MODEL, { kind: "browsers", event: { kind: "open", browser } });
    expect(opened.stage).toEqual({ kind: "browser", id: "browser-1" });
    expect(opened.browsers).toEqual([browser]);
    const openedApp = liveReducer(opened, { kind: "apps", event: { kind: "open", app } });
    expect(openedApp.stage).toEqual({ kind: "app", id: "app-1" });
    expect(openedApp.apps).toEqual([app]);
  });

  it("keeps the stage when a browser changes and shows the next device in use when one closes", () => {
    let model = follow({ kind: "openScreen", serial: "PIXEL", display: "main" });
    model = liveReducer(model, { kind: "agents", event: { kind: "action", action: action({ serial: "browser-1" }) } });
    model = liveReducer(model, { kind: "browsers", event: { kind: "open", browser } });
    model = liveReducer(model, { kind: "browsers", event: { kind: "changed", browser: { ...browser, site: "example.com" } } });
    expect(model.stage).toEqual({ kind: "browser", id: "browser-1" });
    expect(liveDeviceTitle(model.stage, { devices: [], browsers: model.browsers, apps: model.apps }).title).toBe("example.com");

    model = liveReducer(model, { kind: "browsers", event: { kind: "closed", id: "browser-1" } });
    expect(model.stage).toEqual(phoneDevice("PIXEL"));
    expect(model.closed).toBeUndefined();
  });

  it("says what closed in one line when no other device is in use", () => {
    let model = liveReducer(INITIAL_LIVE_MODEL, { kind: "browsers", event: { kind: "open", browser } });
    model = liveReducer(model, { kind: "browsers", event: { kind: "closed", id: "browser-1" } });
    expect(model.stage).toBeUndefined();
    expect(model.closed).toBe("browser");

    let phone = follow({ kind: "openScreen", serial: "PIXEL", display: "main" });
    phone = follow({ kind: "closeScreen", serial: "PIXEL", display: "main" }, phone);
    expect(phone.stage).toBeUndefined();
    expect(phone.closed).toBe("phone");

    expect(closedLiveText("phone")).toBe("The screen closed.");
    expect(closedLiveText("browser")).toBe("This browser is not open.");
    expect(closedLiveText("app")).toBe("This app is not open.");
    expect(EMPTY_LIVE_TEXT).not.toMatch(/phone/i);
  });

  it("loads the open browsers and apps from the lists", () => {
    let model = liveReducer(INITIAL_LIVE_MODEL, { kind: "browserList", list: [browser] });
    model = liveReducer(model, { kind: "appList", list: [app] });
    expect(model.browsers).toEqual([browser]);
    expect(model.apps).toEqual([app]);
  });
});

describe("the live view's title", () => {
  it("uses the canvas names: the phone, the website or the program", () => {
    const devices: Device[] = [{ serial: "PIXEL", state: "device", model: "Pixel_7_Pro" }];
    expect(liveDeviceTitle(phoneDevice("PIXEL"), { devices, browsers: [], apps: [] })).toEqual({
      title: "Pixel 7 Pro",
      tooltip: "Pixel 7 Pro",
    });
    expect(liveDeviceTitle({ kind: "browser", id: "browser-1" }, { devices, browsers: [browser], apps: [] })).toEqual({
      title: "wikipedia.org",
      tooltip: "Browser 1 · wikipedia.org",
    });
    expect(liveDeviceTitle({ kind: "app", id: "app-1" }, { devices, browsers: [], apps: [app] })).toEqual({
      title: "notepad.exe",
      tooltip: "notepad.exe · Notes",
    });
  });

  it("adds the browser number for two browsers on the same site, like the canvas", () => {
    const second: OpenBrowser = { ...browser, id: "browser-2", name: "Browser 2" };
    expect(
      liveDeviceTitle({ kind: "browser", id: "browser-1" }, { devices: [], browsers: [browser, second], apps: [] }).title,
    ).toBe("wikipedia.org (1)");
  });

  it("falls back cleanly before the lists arrive", () => {
    expect(liveDeviceTitle(undefined, { devices: [], browsers: [], apps: [] })).toEqual({
      title: "Ghosthands",
      tooltip: "Ghosthands",
    });
    expect(liveDeviceTitle({ kind: "browser", id: "browser-1" }, { devices: [], browsers: [], apps: [] })).toEqual({
      title: "Browser",
      tooltip: "browser-1",
    });
  });

  it("knows which steps belong to the device in view", () => {
    const app = { kind: "app", id: "app-1" } as const;
    expect(isAboutStage({ serial: "app-1", display: "main" }, app)).toBe(true);
    expect(isAboutStage({ serial: "browser-1", display: "main" }, app)).toBe(false);
    expect(isAboutStage({ serial: "SERIAL1", display: "main" }, phoneDevice("SERIAL1"))).toBe(true);
    expect(isAboutStage({ serial: "SERIAL1", display: "main" }, undefined)).toBe(true);
  });
});
