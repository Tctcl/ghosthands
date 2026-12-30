import { describe, expect, it } from "vitest";
import type { Room } from "../../../shared/rooms.js";
import { commandScreensForDevice } from "../Sidebar";
import { buildCommandCatalog } from "./catalog";

describe("command rows for devices and sessions", () => {
  it("gives an offline phone one Offline row instead of its screens", () => {
    const rows = commandScreensForDevice(
      { serial: "R5CW1234", state: "offline", model: "Pixel_7_Pro" },
      "Pixel 7 Pro",
      [],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ title: "Offline", subtitle: "Pixel 7 Pro", disabled: true, icon: "phone" });
    expect(rows[0]?.screen).toBeUndefined();
  });

  it("gives a ready phone its screens", () => {
    const rooms: readonly Room[] = [];
    const rows = commandScreensForDevice(
      { serial: "R5CW1234", state: "device", model: "Pixel_7_Pro" },
      "Pixel 7 Pro",
      rooms,
    );
    expect(rows.map((row) => row.title)).toContain("Main screen");
    expect(rows.map((row) => row.title)).toContain("Front camera");
    expect(rows.every((row) => row.disabled !== true)).toBe(true);
    expect(rows.every((row) => row.screen !== undefined)).toBe(true);
  });

  it("lists open browsers and apps as rows next to the connect rows", () => {
    const calls: string[] = [];
    const items = buildCommandCatalog({
      quick: [],
      devices: [],
      sessions: [
        {
          id: "browser-1",
          title: "example.com",
          subtitle: "open",
          icon: "globe",
          keywords: ["browser"],
          run: () => calls.push("open-browser"),
        },
        {
          id: "app-1",
          title: "notepad.exe",
          subtitle: "Notes",
          icon: "monitor",
          keywords: ["app"],
          run: () => calls.push("open-app"),
        },
      ],
      screens: [
        {
          id: "PHONE:not-ready",
          title: "Offline",
          subtitle: "Pixel 7 Pro",
          icon: "phone",
          keywords: ["offline"],
          disabled: true,
          onAdd: () => calls.push("should-not-open"),
        },
      ],
      macros: [],
      onOpenSettings: () => undefined,
      onOpenAudio: () => undefined,
      onOpenMacros: () => undefined,
      onOpenFlows: () => undefined,
      onOpenAgent: () => undefined,
      onOpenSetup: () => undefined,
      onOpenConnect: () => calls.push("connect-phone"),
      onOpenConnectBrowser: () => calls.push("connect-browser"),
      onOpenConnectComputer: () => calls.push("connect-computer"),
      onOpenGames: () => undefined,
      onOpenMany: () => undefined,
      onOpenCombined: () => undefined,
      onOpenRescue: () => undefined,
    });
    const sessions = items.filter((item) => item.group === "session");
    expect(sessions.map((item) => item.title)).toEqual(["example.com", "notepad.exe"]);
    for (const item of sessions) item.run();
    expect(calls).toEqual(["open-browser", "open-app"]);

    const offline = items.find((item) => item.id === "screen:PHONE:not-ready");
    expect(offline).toMatchObject({ title: "Offline", hint: "Not ready", disabled: true });
    offline?.run();
    expect(calls).not.toContain("should-not-open");

    const connect = items.filter((item) => item.id.startsWith("action:connect"));
    expect(connect.map((item) => item.title)).toEqual([
      "Connect a phone",
      "Connect a browser",
      "Connect this computer",
    ]);
  });
});
