import { describe, expect, it } from "vitest";
import { inside, mapPoint, shotSize } from "./geometry.js";

describe("geometry", () => {
  it("scales a screenshot down to the longest side, never up", () => {
    expect(shotSize({ width: 1080, height: 2400 }, 1280)).toEqual({ width: 576, height: 1280 });
    expect(shotSize({ width: 720, height: 1280 }, 1280)).toEqual({ width: 720, height: 1280 });
    expect(shotSize({ width: 400, height: 300 }, 1280)).toEqual({ width: 400, height: 300 });
  });

  it("maps points between spaces and clamps them", () => {
    const shot = { width: 576, height: 1280 };
    const video = { width: 1080, height: 2400 };
    expect(mapPoint({ x: 288, y: 640 }, shot, video)).toEqual({ x: 540, y: 1200 });
    expect(mapPoint({ x: 576, y: 1280 }, shot, video)).toEqual({ x: 1079, y: 2399 });
    expect(mapPoint({ x: -5, y: 0 }, shot, video)).toEqual({ x: 0, y: 0 });
  });

  it("tells whether a point is inside", () => {
    expect(inside({ x: 0, y: 0 }, { width: 10, height: 10 })).toBe(true);
    expect(inside({ x: 10, y: 0 }, { width: 10, height: 10 })).toBe(false);
  });
});
