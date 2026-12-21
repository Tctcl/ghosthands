import { describe, expect, it } from "vitest";
import { AGENT_KEY_NAMES, AGENT_KEYS, linePath, scrollGesture, SCROLL_DURATION_MS } from "./gestures.js";

describe("linePath", () => {
  it("goes from start to end in steps over the duration", () => {
    const path = linePath({ x: 0, y: 0 }, { x: 100, y: 200 }, 64, 16);
    expect(path).toHaveLength(5);
    expect(path[0]).toEqual({ x: 0, y: 0, at: 0 });
    expect(path.at(-1)).toEqual({ x: 100, y: 200, at: 64 });
    expect(path[2]).toEqual({ x: 50, y: 100, at: 32 });
  });

  it("has at least a start and an end for very short gestures", () => {
    expect(linePath({ x: 1, y: 1 }, { x: 2, y: 2 }, 0)).toHaveLength(2);
  });
});

describe("scrollGesture", () => {
  const screen = { width: 1000, height: 2000 };

  it("scrolls down by swiping up from the centre", () => {
    expect(scrollGesture("down", "small", screen)).toEqual({ from: { x: 500, y: 1000 }, to: { x: 500, y: 500 } });
    expect(scrollGesture("down", "page", screen)).toEqual({ from: { x: 500, y: 1000 }, to: { x: 500, y: 0 } });
  });

  it("scrolls up by swiping down from the centre", () => {
    expect(scrollGesture("up", "small", screen)).toEqual({ from: { x: 500, y: 1000 }, to: { x: 500, y: 1500 } });
  });

  it("scrolls left by swiping right and right by swiping left", () => {
    expect(scrollGesture("left", "small", screen)).toEqual({ from: { x: 500, y: 1000 }, to: { x: 750, y: 1000 } });
    expect(scrollGesture("right", "page", screen, { x: 800, y: 500 })).toEqual({
      from: { x: 800, y: 500 },
      to: { x: 200, y: 500 },
    });
  });

  it("starts at the given point and keeps both endpoints inside the screen", () => {
    const edge = scrollGesture("down", "page", screen, { x: 100, y: 100 });
    expect(edge).toEqual({ from: { x: 100, y: 100 }, to: { x: 100, y: 0 } });
    const outside = scrollGesture("left", "small", screen, { x: -20, y: 5000 });
    expect(outside.from).toEqual({ x: 0, y: 1999 });
    expect(outside.to.x).toBeGreaterThanOrEqual(0);
    expect(outside.to.x).toBeLessThan(screen.width);
    for (const direction of ["up", "down", "left", "right"] as const) {
      for (const amount of ["small", "page"] as const) {
        const swipe = scrollGesture(direction, amount, screen);
        for (const point of [swipe.from, swipe.to]) {
          expect(point.x).toBeGreaterThanOrEqual(0);
          expect(point.x).toBeLessThan(screen.width);
          expect(point.y).toBeGreaterThanOrEqual(0);
          expect(point.y).toBeLessThan(screen.height);
        }
      }
    }
  });

  it("uses 300 ms", () => {
    expect(SCROLL_DURATION_MS).toBe(300);
  });
});

describe("AGENT_KEYS", () => {
  it("lists every name with a key code", () => {
    expect(AGENT_KEY_NAMES).toContain("back");
    expect(AGENT_KEYS.recents).toBe(187);
  });
});
