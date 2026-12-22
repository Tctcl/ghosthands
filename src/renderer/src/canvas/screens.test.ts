import { describe, expect, it } from "vitest";
import type { Device } from "../../../shared/devices.js";
import type { Room } from "../../../shared/rooms.js";
import type { ScreenInfo } from "../../../shared/screen.js";
import {
  cameraScreenRef,
  deriveScreens,
  displayForScreenRef,
  displayScreenRef,
  facingForScreenRef,
  isMainScreenRef,
  switchScreenRef,
} from "./screens";

function device(serial: string, state = "device", model?: string): Device {
  return { serial, state, ...(model === undefined ? {} : { model }) };
}

function screen(serial: string, display: string, kind: ScreenInfo["kind"], label: string): ScreenInfo {
  return { id: { serial, display }, serial, display, kind, label };
}

function room(id: string, serial: string, display: string, fallback = false): Room {
  return { id, serial, app: "com.example.app", display, fallback };
}

describe("screen refs", () => {
  it("builds display, camera and Switch references with stable ids", () => {
    const main = displayScreenRef("PIXEL", "main", "Pixel 7 Pro");
    expect(main).toEqual({
      id: "PIXEL#main",
      deviceKey: "PIXEL",
      kind: "display",
      title: "Pixel 7 Pro",
      subtitle: "",
    });
    expect(displayForScreenRef(main)).toBe("main");
    expect(isMainScreenRef(main)).toBe(true);

    const virtual = displayScreenRef("PIXEL", "virtual-2", "Pixel 7 Pro");
    expect(virtual).toMatchObject({ id: "PIXEL#virtual-2", kind: "virtual", subtitle: "virtual display" });
    expect(displayForScreenRef(virtual)).toBe("virtual-2");
    expect(isMainScreenRef(virtual)).toBe(false);

    const physical = displayScreenRef("PIXEL", "display-1", "Pixel 7 Pro", "HDMI");
    expect(physical).toMatchObject({ id: "PIXEL#display-1", kind: "display", subtitle: "HDMI" });

    const back = cameraScreenRef("PIXEL", "back", "Pixel 7 Pro");
    expect(back).toEqual({
      id: "PIXEL#cam-back",
      deviceKey: "PIXEL",
      kind: "back-cam",
      title: "Back camera",
      subtitle: "Pixel 7 Pro",
    });
    expect(facingForScreenRef(back)).toBe("back");
    expect(displayForScreenRef(back)).toBeUndefined();

    const front = cameraScreenRef("PIXEL", "front", "Pixel 7 Pro");
    expect(front.kind).toBe("front-cam");
    expect(facingForScreenRef(front)).toBe("front");

    const sw = switchScreenRef("192.168.1.50");
    expect(sw).toEqual({
      id: "192.168.1.50#switch",
      deviceKey: "192.168.1.50",
      kind: "switch",
      title: "Nintendo Switch",
      subtitle: "handheld",
    });
    expect(isMainScreenRef(sw)).toBe(true);
    expect(switchScreenRef(" 192.168.1.50 ", "  Lounge Switch  ").title).toBe("Lounge Switch");
  });
});

describe("deriveScreens", () => {
  it("returns nothing without ready devices or consoles", () => {
    expect(deriveScreens({ devices: [] })).toEqual([]);
    expect(
      deriveScreens({
        devices: [device("AUTH", "unauthorized", "Pixel_7"), device("OFF", "offline")],
      }),
    ).toEqual([]);
  });

  it("lists main screen, virtual displays and both cameras for a ready phone", () => {
    const screens = deriveScreens({
      devices: [device("PIXEL", "device", "Pixel_7_Pro")],
      screens: {
        PIXEL: [
          screen("PIXEL", "main", "main", "Main screen"),
          screen("PIXEL", "display-1", "physical", "HDMI screen"),
          screen("PIXEL", "virtual-1", "virtual", "Virtual display 1"),
        ],
      },
      rooms: [
        room("room-1", "PIXEL", "room-1"),
        room("fallback", "PIXEL", "main", true),
        room("other-device", "OTHER", "room-2"),
      ],
    });

    expect(screens.map((item) => item.id)).toEqual([
      "PIXEL#main",
      "PIXEL#display-1",
      "PIXEL#virtual-1",
      "PIXEL#room-1",
      "PIXEL#cam-front",
      "PIXEL#cam-back",
    ]);
    expect(screens[0]).toMatchObject({ title: "Pixel 7 Pro", subtitle: "" });
    expect(screens[1]).toMatchObject({ kind: "display", subtitle: "HDMI screen" });
    expect(screens[2]).toMatchObject({ kind: "virtual", title: "Pixel 7 Pro", subtitle: "virtual display" });
    expect(screens[3]).toMatchObject({ kind: "virtual", deviceKey: "PIXEL", subtitle: "virtual display" });
    expect(screens[4]).toMatchObject({ title: "Front camera", subtitle: "Pixel 7 Pro" });
    expect(screens[5]).toMatchObject({ title: "Back camera", subtitle: "Pixel 7 Pro" });
  });

  it("does not duplicate screens reported by both the display list and open rooms", () => {
    const screens = deriveScreens({
      devices: [device("PIXEL", "device", "Pixel_7")],
      screens: {
        PIXEL: [
          screen("PIXEL", "main", "main", "Main screen"),
          screen("PIXEL", "room-1", "room", "Room room-1"),
        ],
      },
      rooms: [room("room-1", "PIXEL", "room-1")],
    });
    expect(screens.filter((item) => item.id === "PIXEL#room-1")).toHaveLength(1);
    expect(screens.filter((item) => item.id === "PIXEL#main")).toHaveLength(1);
  });

  it("adds Switch consoles with handheld subtitles and ignores bad addresses", () => {
    const screens = deriveScreens({
      devices: [],
      switches: [
        { ip: "192.168.1.50" },
        { ip: "not-an-ip", name: "Broken" },
        { ip: " 192.168.1.60 ", name: "Lounge Switch" },
      ],
    });
    expect(screens).toEqual([
      {
        id: "192.168.1.50#switch",
        deviceKey: "192.168.1.50",
        kind: "switch",
        title: "Nintendo Switch",
        subtitle: "handheld",
      },
      {
        id: "192.168.1.60#switch",
        deviceKey: "192.168.1.60",
        kind: "switch",
        title: "Lounge Switch",
        subtitle: "handheld",
      },
    ]);
  });

  it("keeps devices in the order they were listed", () => {
    const screens = deriveScreens({
      devices: [device("B", "device", "Phone_B"), device("A", "device", "Phone_A")],
      switches: [{ ip: "10.0.0.5" }],
    });
    expect(screens.map((item) => item.deviceKey)).toEqual(["B", "B", "B", "A", "A", "A", "10.0.0.5"]);
    expect(new Set(screens.map((item) => item.id)).size).toBe(screens.length);
  });
});
