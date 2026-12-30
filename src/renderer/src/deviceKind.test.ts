import { describe, expect, it } from "vitest";
import {
  activityDeviceKind,
  deviceKindForKey,
  kindIcon,
  questionDeviceKind,
  screenKind,
} from "./deviceKind";

describe("one icon per kind", () => {
  it("gives phone, browser and app one distinct icon each", () => {
    expect(kindIcon("phone")).toBe("phone");
    expect(kindIcon("browser")).toBe("globe");
    expect(kindIcon("app")).toBe("monitor");
    expect(new Set([kindIcon("phone"), kindIcon("browser"), kindIcon("app")]).size).toBe(3);
  });

  it("maps screen kinds to the same kinds", () => {
    expect(screenKind({ kind: "display" })).toBe("phone");
    expect(screenKind({ kind: "virtual" })).toBe("phone");
    expect(screenKind({ kind: "front-cam" })).toBe("phone");
    expect(screenKind({ kind: "browser" })).toBe("browser");
    expect(screenKind({ kind: "own-browser" })).toBe("browser");
    expect(screenKind({ kind: "app" })).toBe("app");
  });
});

describe("reading a kind from a key or name", () => {
  it("knows browser sessions and apps apart from phones", () => {
    expect(deviceKindForKey("browser-1")).toBe("browser");
    expect(deviceKindForKey("browser")).toBe("browser");
    expect(deviceKindForKey("browser@work:shop.example")).toBe("browser");
    expect(deviceKindForKey("desktop")).toBe("app");
    expect(deviceKindForKey("desktop:C:\\Program Files\\Notes\\notes.exe")).toBe("app");
    expect(deviceKindForKey("pc")).toBe("app");
    expect(deviceKindForKey("app-1")).toBe("app");
    expect(deviceKindForKey("R5CW1234")).toBe("phone");
    expect(deviceKindForKey(undefined)).toBe("phone");
  });

  it("uses the tool and serial of an activity entry", () => {
    expect(activityDeviceKind({ serial: "browser-1", tool: "browser_act", deviceName: "browser-1" })).toBe("browser");
    expect(activityDeviceKind({ serial: "desktop", tool: "desktop_act", deviceName: "notepad.exe" })).toBe("app");
    expect(activityDeviceKind({ serial: "R5CW1234", tool: "tap", deviceName: "Pixel 7 Pro" })).toBe("phone");
  });

  it("knows the kind of a question from its serial or device name", () => {
    expect(questionDeviceKind("browser-1", "Browser 1")).toBe("browser");
    expect(questionDeviceKind("desktop", "notepad.exe")).toBe("app");
    expect(questionDeviceKind(undefined, "this PC")).toBe("app");
    expect(questionDeviceKind(undefined, "Browser 1")).toBe("browser");
    expect(questionDeviceKind("R5CW1234", "Pixel 7 Pro")).toBe("phone");
    expect(questionDeviceKind(undefined, undefined)).toBeUndefined();
  });
});
