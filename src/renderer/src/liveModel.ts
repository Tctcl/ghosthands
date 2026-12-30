import type { ActivityEntry, AgentAction, AgentsEvent } from "../../shared/agents.js";
import type { BrowsersEvent, OpenBrowser } from "../../shared/browsers.js";
import type { AppsEvent, OpenApp } from "../../shared/desktops.js";
import { displayName, type Device } from "../../shared/devices.js";
import { MAIN_DISPLAY } from "../../shared/screen.js";
import { browserLabel } from "./browserLabel";
import { deviceKindForKey, type DeviceKind } from "./deviceKind";

/** The device the live view shows: a phone screen, a browser or a program on this computer. */
export type LiveDevice =
  | { readonly kind: "phone"; readonly serial: string; readonly display: string }
  | { readonly kind: "browser"; readonly id: string }
  | { readonly kind: "app"; readonly id: string };

export interface LiveModel {
  readonly stage: LiveDevice | undefined;
  /** The kind of device that just closed while nothing else is shown. */
  readonly closed: DeviceKind | undefined;
  /** Devices seen recently, newest first, so closing one can show the next in use. */
  readonly recent: readonly LiveDevice[];
  readonly browsers: readonly OpenBrowser[];
  readonly apps: readonly OpenApp[];
}

export const INITIAL_LIVE_MODEL: LiveModel = {
  stage: undefined,
  closed: undefined,
  recent: [],
  browsers: [],
  apps: [],
};

export const EMPTY_LIVE_TEXT = "The device the agent uses shows here.";

const MAX_RECENT = 20;

export type LiveAction =
  | { readonly kind: "agents"; readonly event: AgentsEvent }
  | { readonly kind: "browsers"; readonly event: BrowsersEvent }
  | { readonly kind: "apps"; readonly event: AppsEvent }
  | { readonly kind: "browserList"; readonly list: readonly OpenBrowser[] }
  | { readonly kind: "appList"; readonly list: readonly OpenApp[] };

export function phoneDevice(serial: string, display: string = MAIN_DISPLAY): LiveDevice {
  return { kind: "phone", serial, display };
}

/** The device an agent's action was on. Browser ids and app ids name those devices. */
export function liveDeviceForAction(action: Pick<AgentAction, "serial" | "display">): LiveDevice {
  const kind = deviceKindForKey(action.serial);
  if (kind === "browser") return { kind: "browser", id: action.serial };
  if (kind === "app") return { kind: "app", id: action.serial };
  return phoneDevice(action.serial, action.display ?? MAIN_DISPLAY);
}

/** Whether an activity entry is about the device in view, so the line never describes another one. */
export function isAboutStage(entry: Pick<ActivityEntry, "serial" | "display">, stage: LiveDevice | undefined): boolean {
  return stage === undefined || sameDevice(liveDeviceForAction({ serial: entry.serial, display: entry.display ?? MAIN_DISPLAY }), stage);
}

export function closedLiveText(kind: DeviceKind): string {
  switch (kind) {
    case "phone":
      return "The screen closed.";
    case "browser":
      return "This browser is not open.";
    case "app":
      return "This app is not open.";
  }
}

export interface LiveInfo {
  readonly devices: readonly Device[];
  readonly browsers: readonly OpenBrowser[];
  readonly apps: readonly OpenApp[];
}

export interface LiveTitle {
  readonly title: string;
  readonly tooltip: string;
}

/** The name the canvas uses for the device: the phone's name, the website, or the program's name. */
export function liveDeviceTitle(device: LiveDevice | undefined, info: LiveInfo): LiveTitle {
  if (device === undefined) return { title: "Ghosthands", tooltip: "Ghosthands" };
  switch (device.kind) {
    case "phone": {
      const phone = info.devices.find((item) => item.serial === device.serial);
      const title = phone === undefined ? device.serial : displayName(phone);
      return { title, tooltip: title };
    }
    case "browser": {
      const browser = info.browsers.find((item) => item.id === device.id);
      if (browser === undefined) return { title: "Browser", tooltip: device.id };
      const label = browserLabel(browser, info.browsers);
      return { title: label.display, tooltip: label.tooltip };
    }
    case "app": {
      const app = info.apps.find((item) => item.id === device.id);
      if (app === undefined) return { title: device.id, tooltip: device.id };
      return { title: app.name, tooltip: app.title === "" ? app.name : `${app.name} · ${app.title}` };
    }
  }
}

function sameDevice(left: LiveDevice, right: LiveDevice): boolean {
  if (left.kind !== right.kind) return false;
  if (left.kind === "phone" && right.kind === "phone") {
    return left.serial === right.serial && left.display === right.display;
  }
  if (left.kind === "browser" && right.kind === "browser") return left.id === right.id;
  if (left.kind === "app" && right.kind === "app") return left.id === right.id;
  return false;
}

function present(device: LiveDevice, model: LiveModel): boolean {
  if (device.kind === "browser") return model.browsers.some((browser) => browser.id === device.id);
  if (device.kind === "app") return model.apps.some((app) => app.id === device.id);
  return true;
}

function follow(model: LiveModel, device: LiveDevice): LiveModel {
  if (model.stage !== undefined && sameDevice(model.stage, device) && model.closed === undefined) return model;
  const recent = [device, ...model.recent.filter((item) => !sameDevice(item, device))].slice(0, MAX_RECENT);
  return { ...model, stage: device, closed: undefined, recent };
}

function close(model: LiveModel, device: LiveDevice): LiveModel {
  const recent = model.recent.filter((item) => !sameDevice(item, device));
  if (model.stage === undefined || !sameDevice(model.stage, device)) return { ...model, recent };
  const next = recent.find((item) => present(item, model));
  if (next !== undefined) return { ...model, stage: next, closed: undefined, recent };
  return { ...model, stage: undefined, closed: device.kind, recent };
}

function upsertBrowser(list: readonly OpenBrowser[], browser: OpenBrowser): readonly OpenBrowser[] {
  const index = list.findIndex((item) => item.id === browser.id);
  if (index < 0) return [...list, browser];
  const next = [...list];
  next[index] = browser;
  return next;
}

function upsertApp(list: readonly OpenApp[], app: OpenApp): readonly OpenApp[] {
  const index = list.findIndex((item) => item.id === app.id);
  if (index < 0) return [...list, app];
  const next = [...list];
  next[index] = app;
  return next;
}

function browserEvent(model: LiveModel, event: BrowsersEvent): LiveModel {
  switch (event.kind) {
    case "open": {
      const updated = { ...model, browsers: upsertBrowser(model.browsers, event.browser) };
      return follow(updated, { kind: "browser", id: event.browser.id });
    }
    case "changed":
      return { ...model, browsers: upsertBrowser(model.browsers, event.browser) };
    case "closed": {
      const updated = { ...model, browsers: model.browsers.filter((browser) => browser.id !== event.id) };
      return close(updated, { kind: "browser", id: event.id });
    }
    case "picture":
      return model;
  }
}

function appEvent(model: LiveModel, event: AppsEvent): LiveModel {
  switch (event.kind) {
    case "open": {
      const updated = { ...model, apps: upsertApp(model.apps, event.app) };
      return follow(updated, { kind: "app", id: event.app.id });
    }
    case "changed":
      return { ...model, apps: upsertApp(model.apps, event.app) };
    case "closed": {
      const updated = { ...model, apps: model.apps.filter((app) => app.id !== event.id) };
      return close(updated, { kind: "app", id: event.id });
    }
    case "picture":
      return model;
  }
}

export function liveReducer(model: LiveModel, action: LiveAction): LiveModel {
  switch (action.kind) {
    case "agents": {
      const event = action.event;
      switch (event.kind) {
        case "openScreen":
          return follow(model, phoneDevice(event.serial, event.display));
        case "action":
          return follow(model, liveDeviceForAction(event.action));
        case "closeScreen":
          return close(model, phoneDevice(event.serial, event.display));
        default:
          return model;
      }
    }
    case "browsers":
      return browserEvent(model, action.event);
    case "apps":
      return appEvent(model, action.event);
    case "browserList":
      return { ...model, browsers: action.list };
    case "appList":
      return { ...model, apps: action.list };
  }
}
