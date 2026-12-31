import { describe, expect, it } from "vitest";
import {
  COMPACT_OVERLAY_WIDTH,
  containRect,
  isCompactWidth,
  mapToPicture,
  pointInRect,
  relativeRect,
  sameRect,
  unscaledRect,
} from "./geometry";

describe("picture geometry", () => {
  it("measures a panel that is still growing in its final pixels", () => {
    expect(
      unscaledRect({ left: 5, top: 10, width: 100, height: 200 }, { width: 200, height: 250 }, { width: 800, height: 1000 }),
    ).toEqual({ left: 20, top: 40, width: 400, height: 800 });
    const rect = { left: 1, top: 2, width: 3, height: 4 };
    expect(unscaledRect(rect, { width: 0, height: 0 }, { width: 800, height: 1000 })).toEqual(rect);
  });

  it("fits the picture into its box without stretching it", () => {
    const fitted = containRect(
      { left: 0, top: 0, width: 1600, height: 900 },
      { width: 400, height: 300 },
    );
    expect(fitted).toEqual({ left: 200, top: 0, width: 1200, height: 900 });
  });

  it("maps a click to a fraction of the picture and ignores the bars around it", () => {
    const box = { left: 100, top: 50, width: 1600, height: 900 };
    const frame = { width: 400, height: 300 };
    const picture = containRect(box, frame);
    expect(picture.left).toBe(300);
    expect(mapToPicture(box, frame, 300, 50)).toEqual({ x: 0, y: 0 });
    expect(mapToPicture(box, frame, 1500, 950)).toEqual({ x: 1, y: 1 });
    const centre = mapToPicture(box, frame, 900, 500);
    expect(centre?.x).toBeCloseTo(0.5, 5);
    expect(centre?.y).toBeCloseTo(0.5, 5);
    expect(mapToPicture(box, frame, 150, 500)).toBeUndefined();
    expect(mapToPicture(box, frame, 900, 20)).toBeUndefined();
    expect(mapToPicture(box, frame, 1700, 500)).toBeUndefined();
  });

  it("treats an empty frame as no picture", () => {
    expect(mapToPicture({ left: 0, top: 0, width: 100, height: 100 }, { width: 0, height: 0 }, 50, 50)).toBeUndefined();
  });

  it("maps clicks against the displayed upright size of a turned picture", () => {
    const box = { left: 0, top: 0, width: 400, height: 400 };
    // A 320 x 180 sensor frame turned 90 degrees is shown as 180 x 320, centred in the box.
    const turned = { width: 180, height: 320 };
    const picture = containRect(box, turned);
    expect(picture).toEqual({ left: 87.5, top: 0, width: 225, height: 400 });
    const topLeft = mapToPicture(box, turned, picture.left, picture.top);
    expect(topLeft?.x).toBeCloseTo(0, 5);
    expect(topLeft?.y).toBeCloseTo(0, 5);
    const bottomRight = mapToPicture(box, turned, picture.left + picture.width, picture.top + picture.height);
    expect(bottomRight?.x).toBeCloseTo(1, 5);
    expect(bottomRight?.y).toBeCloseTo(1, 5);
    expect(mapToPicture(box, turned, 20, 200)).toBeUndefined();
  });

  it("moves rectangles and points relative to the overlay", () => {
    expect(relativeRect({ left: 10, top: 20, width: 100, height: 80 }, { left: 30, top: 40, width: 50, height: 30 })).toEqual({
      left: 20,
      top: 20,
      width: 50,
      height: 30,
    });
    expect(pointInRect({ left: 10, top: 20, width: 200, height: 100 }, { x: 0.25, y: 0.75 })).toEqual({
      x: 60,
      y: 95,
    });
    expect(sameRect({ left: 1, top: 2, width: 3, height: 4 }, { left: 1.1, top: 2.1, width: 3, height: 4 })).toBe(true);
    expect(sameRect({ left: 1, top: 2, width: 3, height: 4 }, { left: 2, top: 2, width: 3, height: 4 })).toBe(false);
    expect(sameRect(undefined, undefined)).toBe(true);
    expect(sameRect(undefined, { left: 0, top: 0, width: 1, height: 1 })).toBe(false);
  });

  it("uses fewer controls below the compact width", () => {
    expect(isCompactWidth(COMPACT_OVERLAY_WIDTH - 1)).toBe(true);
    expect(isCompactWidth(COMPACT_OVERLAY_WIDTH)).toBe(false);
    expect(isCompactWidth(0)).toBe(false);
  });
});
