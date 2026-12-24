import { describe, expect, it } from "vitest";
import { fitContain } from "./geometry.js";
import {
  buildScreenInfos,
  displayIdForPhysical,
  formatScreenId,
  parseScreenId,
  physicalDisplayIdFor,
  screenDisplayKind,
  screenId,
  toVideoNormalized,
  toVideoPosition,
  toVideoVector,
  toViewNormalized,
} from "./screen.js";

describe("screen ids", () => {
  it("builds, formats and parses a serial and display id", () => {
    const id = screenId("SERIAL1", "virtual-2");
    expect(id).toEqual({ serial: "SERIAL1", display: "virtual-2" });
    expect(formatScreenId(id)).toBe("SERIAL1#virtual-2");
    expect(parseScreenId("SERIAL1#virtual-2")).toEqual(id);
    expect(parseScreenId("192.168.1.20:5555#display-1")).toEqual({
      serial: "192.168.1.20:5555",
      display: "display-1",
    });
    expect(parseScreenId("no-separator")).toBeUndefined();
    expect(parseScreenId("#main")).toBeUndefined();
    expect(parseScreenId("SERIAL1#")).toBeUndefined();
  });

  it("maps display ids to kinds and Android display ids", () => {
    expect(screenDisplayKind("main")).toBe("main");
    expect(screenDisplayKind("display-2")).toBe("physical");
    expect(screenDisplayKind("virtual-1")).toBe("virtual");
    expect(screenDisplayKind("room-3")).toBe("room");
    expect(physicalDisplayIdFor("main")).toBe(0);
    expect(physicalDisplayIdFor("display-2")).toBe(2);
    expect(physicalDisplayIdFor("virtual-1")).toBeUndefined();
    expect(displayIdForPhysical(0)).toBe("main");
    expect(displayIdForPhysical(2)).toBe("display-2");
  });

  it("lists one panel per physical and virtual screen for a device", () => {
    const screens = buildScreenInfos(
      "SERIAL1",
      [
        { id: 0, name: "Built-in Screen", width: 1080, height: 2400, dpi: 420 },
        { id: 1, name: "HDMI Screen", width: 1920, height: 1080, dpi: 213 },
      ],
      [
        {
          id: screenId("SERIAL1", "virtual-1"),
          serial: "SERIAL1",
          display: "virtual-1",
          kind: "virtual",
          label: "Virtual display 1",
          width: 720,
          height: 1280,
          dpi: 240,
          running: true,
        },
        {
          id: screenId("SERIAL2", "virtual-9"),
          serial: "SERIAL2",
          display: "virtual-9",
          kind: "virtual",
          label: "Other device",
        },
      ],
    );
    expect(screens.map((screen) => [screen.serial, screen.display, screen.kind, screen.label])).toEqual([
      ["SERIAL1", "main", "main", "Built-in Screen"],
      ["SERIAL1", "display-1", "physical", "HDMI Screen"],
      ["SERIAL1", "virtual-1", "virtual", "Virtual display 1"],
    ]);
    expect(screens[0]?.id).toEqual(screenId("SERIAL1", "main"));
    expect(screens[2]?.running).toBe(true);
  });

  it("keeps the main screen when dumpsys reports no displays", () => {
    expect(buildScreenInfos("SERIAL1", [])).toEqual([
      {
        id: screenId("SERIAL1", "main"),
        serial: "SERIAL1",
        display: "main",
        kind: "main",
        label: "Main screen",
        androidDisplayId: 0,
      },
    ]);
  });
});

describe("toVideoPosition", () => {
  const video = { width: 1080, height: 2400 };

  it("maps pointer positions after the video is scaled down into the free area", () => {
    const fitted = fitContain(video, { width: 800, height: 400 });
    const rect = { left: 100, top: 50, width: fitted.width, height: fitted.height };
    expect(fitted).toEqual({ x: 310, y: 0, width: 180, height: 400, scale: 1 / 6 });
    expect(toVideoPosition(100 + 90, 50 + 200, rect, video)).toEqual({ x: 540, y: 1200 });
    expect(toVideoPosition(100 + 45, 50 + 100, rect, video)).toEqual({ x: 270, y: 600 });
    expect(toVideoPosition(100, 50, rect, video)).toEqual({ x: 0, y: 0 });
    expect(toVideoPosition(100 + 180, 50 + 400, rect, video)).toEqual({ x: 1079, y: 2399 });
  });

  it("clamps outside points to the video frame", () => {
    const rect = { left: 10, top: 20, width: 360, height: 800 };
    expect(toVideoPosition(-50, -50, rect, video)).toEqual({ x: 0, y: 0 });
    expect(toVideoPosition(999, 999, rect, video)).toEqual({ x: 1079, y: 2399 });
  });

  it("maps pointer positions back through a rotated view", () => {
    // 1080x2400 rotated clockwise 90 degrees displays in an 800x360 box.
    const rect = { left: 10, top: 20, width: 800, height: 360 };
    expect(toVideoPosition(10, 20, rect, video, 90)).toEqual({ x: 0, y: 2399 });
    expect(toVideoPosition(10 + 800, 20, rect, video, 90)).toEqual({ x: 0, y: 0 });
    expect(toVideoPosition(10 + 400, 20 + 180, rect, video, 90)).toEqual({ x: 540, y: 1200 });
    expect(toVideoPosition(10 + 400, 20, rect, video, 90)).toEqual({ x: 0, y: 1200 });
    expect(toVideoPosition(10 + 800, 20 + 180, rect, video, 90)).toEqual({ x: 540, y: 0 });

    expect(toVideoPosition(10, 20, rect, video, 270)).toEqual({ x: 1079, y: 0 });
    expect(toVideoPosition(10 + 400, 20 + 180, rect, video, 270)).toEqual({ x: 540, y: 1200 });

    expect(toVideoPosition(10, 20, rect, video, 180)).toEqual({ x: 1079, y: 2399 });
    expect(toVideoPosition(10 + 400, 20 + 180, rect, video, 180)).toEqual({ x: 540, y: 1200 });
  });

  it("returns normalized fractions for overlays", () => {
    expect(toVideoNormalized(55, 70, { left: 5, top: 10, width: 100, height: 200 })).toEqual({ x: 0.5, y: 0.3 });
    expect(toVideoNormalized(-10, 999, { left: 0, top: 0, width: 100, height: 100 })).toEqual({ x: 0, y: 1 });
    expect(toVideoNormalized(50, 50, { left: 0, top: 0, width: 0, height: 100 })).toEqual({ x: 0, y: 0 });
  });
});

describe("a turned picture", () => {
  const rect = { left: 0, top: 0, width: 1, height: 1 };

  it("shows a point of the video where a click on it maps back", () => {
    for (const turn of [0, 90, 180, 270] as const) {
      const view = toViewNormalized({ x: 0.25, y: 0.75 }, turn);
      const back = toVideoNormalized(view.x, view.y, rect, turn);
      expect(back.x).toBeCloseTo(0.25);
      expect(back.y).toBeCloseTo(0.75);
    }
  });

  it("turns movements like the positions they connect", () => {
    for (const turn of [0, 90, 180, 270] as const) {
      const from = toVideoNormalized(0.4, 0.4, rect, turn);
      const to = toVideoNormalized(0.6, 0.5, rect, turn);
      const vector = toVideoVector({ x: 0.2, y: 0.1 }, turn);
      expect(vector.x).toBeCloseTo(to.x - from.x);
      expect(vector.y).toBeCloseTo(to.y - from.y);
    }
  });
});
