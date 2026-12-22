import { describe, expect, it } from "vitest";
import { computeTourLayout, expandTargetRect, intersectsViewport, type Rect } from "./highlight";

const VIEWPORT = { width: 1280, height: 800 };
const TOOLTIP = { width: 340, height: 160 };

function inside(rect: Rect, viewport = VIEWPORT, margin = 12): boolean {
  return (
    rect.left >= margin &&
    rect.top >= margin &&
    rect.left + rect.width <= viewport.width - margin &&
    rect.top + rect.height <= viewport.height - margin
  );
}

describe("tour highlight positioning", () => {
  it("pads the target and keeps it inside the viewport", () => {
    expect(expandTargetRect({ left: 100, top: 100, width: 200, height: 40 }, 6, VIEWPORT)).toEqual({
      left: 94,
      top: 94,
      width: 212,
      height: 52,
    });
    expect(expandTargetRect({ left: 2, top: 2, width: 10, height: 10 }, 6, VIEWPORT)).toEqual({
      left: 0,
      top: 0,
      width: 18,
      height: 18,
    });
    expect(expandTargetRect({ left: 1270, top: 790, width: 20, height: 20 }, 6, VIEWPORT)).toEqual({
      left: 1264,
      top: 784,
      width: 16,
      height: 16,
    });
    expect(intersectsViewport({ left: 100, top: 100, width: 10, height: 10 }, VIEWPORT)).toBe(true);
    expect(intersectsViewport({ left: -20, top: 100, width: 10, height: 10 }, VIEWPORT)).toBe(false);
    expect(intersectsViewport({ left: 100, top: 100, width: 0, height: 10 }, VIEWPORT)).toBe(false);
  });

  it("places the tooltip below a target near the top with room below", () => {
    const layout = computeTourLayout({ left: 400, top: 0, width: 500, height: 56 }, TOOLTIP, VIEWPORT);
    expect(layout.placement).toBe("bottom");
    expect(layout.highlight).toEqual({ left: 394, top: 0, width: 512, height: 62 });
    expect(layout.tooltip.top).toBe(62 + 12);
    expect(layout.tooltip.left).toBe(400 + 250 - 170);
    expect(inside(layout.tooltip)).toBe(true);
  });

  it("places the tooltip above a target near the bottom", () => {
    const layout = computeTourLayout({ left: 0, top: 652, width: 1280, height: 148 }, TOOLTIP, VIEWPORT);
    expect(layout.placement).toBe("top");
    expect(layout.tooltip.top).toBe(646 - 12 - 160);
    expect(inside(layout.tooltip)).toBe(true);
  });

  it("uses the side with room for a tall right panel", () => {
    const layout = computeTourLayout({ left: 948, top: 100, width: 332, height: 600 }, TOOLTIP, VIEWPORT);
    expect(layout.placement).toBe("left");
    expect(layout.tooltip.left + layout.tooltip.width).toBeLessThanOrEqual(942 - 12);
    expect(inside(layout.tooltip)).toBe(true);
  });

  it("keeps the tooltip inside the margin near every edge", () => {
    for (const target of [
      { left: 0, top: 0, width: 80, height: 40 },
      { left: 1200, top: 0, width: 80, height: 40 },
      { left: 0, top: 740, width: 80, height: 40 },
      { left: 1200, top: 740, width: 80, height: 40 },
    ]) {
      const layout = computeTourLayout(target, TOOLTIP, VIEWPORT);
      expect(inside(layout.tooltip)).toBe(true);
      expect(layout.placement).not.toBe("center");
    }
  });

  it("centers the tooltip with no highlight when the target is missing or off-screen", () => {
    const missing = computeTourLayout(undefined, TOOLTIP, VIEWPORT);
    expect(missing.placement).toBe("center");
    expect(missing.highlight).toBeUndefined();
    expect(missing.tooltip).toEqual({
      left: (1280 - 340) / 2,
      top: (800 - 160) / 2,
      width: 340,
      height: 160,
    });

    const offscreen = computeTourLayout({ left: -500, top: 100, width: 100, height: 40 }, TOOLTIP, VIEWPORT);
    expect(offscreen.placement).toBe("center");
    expect(offscreen.highlight).toBeUndefined();
    expect(offscreen.tooltip.left).toBe((1280 - 340) / 2);
  });

  it("handles a viewport smaller than the tooltip without negative positions", () => {
    const small = { width: 300, height: 200 };
    const layout = computeTourLayout({ left: 20, top: 20, width: 260, height: 100 }, TOOLTIP, small);
    expect(layout.tooltip.left).toBeGreaterThanOrEqual(12);
    expect(layout.tooltip.top).toBeGreaterThanOrEqual(12);
    expect(Number.isFinite(layout.tooltip.left)).toBe(true);
    expect(Number.isFinite(layout.tooltip.top)).toBe(true);
    const empty = computeTourLayout(undefined, TOOLTIP, { width: 0, height: 0 });
    expect(empty.placement).toBe("center");
    expect(empty.highlight).toBeUndefined();
  });

  it("respects custom padding, gap and margin", () => {
    const layout = computeTourLayout(
      { left: 100, top: 100, width: 100, height: 40 },
      TOOLTIP,
      VIEWPORT,
      { padding: 0, gap: 20, margin: 20 },
    );
    expect(layout.highlight).toEqual({ left: 100, top: 100, width: 100, height: 40 });
    expect(layout.placement).toBe("bottom");
    expect(layout.tooltip.top).toBe(140 + 20);
    expect(layout.tooltip.top).toBeGreaterThanOrEqual(20);
  });
});
