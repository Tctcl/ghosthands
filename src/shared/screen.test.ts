import { describe, expect, it } from "vitest";
import { fitContain } from "./geometry.js";
import { toVideoNormalized, toVideoPosition } from "./screen.js";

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
