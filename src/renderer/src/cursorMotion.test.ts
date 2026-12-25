import { describe, expect, it } from "vitest";
import { parseTranslate, planMove } from "./cursorMotion";

describe("planMove", () => {
  it("glides to a tap from where the cursor is, and never takes long", () => {
    const far = planMove({ x: 0, y: 0 }, { x: 2000, y: 2000 });
    expect(far?.durationMs).toBe(260);
    expect(far?.frames.map((frame) => frame.at)).toEqual([{ x: 0, y: 0 }, { x: 2000, y: 2000 }]);
    expect(planMove({ x: 5, y: 5 }, { x: 5, y: 5 })).toBeUndefined();
  });

  it("reaches the start of a swipe early and ends together with the finger", () => {
    const move = planMove({ x: 0, y: 0 }, { x: 100, y: 500 }, { from: { x: 100, y: 900 }, durationMs: 1200 });
    expect(move?.durationMs).toBe(1200);
    expect(move?.frames[1]).toMatchObject({ at: { x: 100, y: 900 }, offset: 0.1 });
    expect(planMove({ x: 0, y: 0 }, { x: 1, y: 1 }, { from: { x: 0, y: 0 }, durationMs: 100 })?.frames[1]?.offset).toBe(0.35);
  });
});

describe("parseTranslate", () => {
  it("reads a position in pixels", () => {
    expect(parseTranslate("12.5px -3px")).toEqual({ x: 12.5, y: -3 });
    expect(parseTranslate("8px")).toEqual({ x: 8, y: 0 });
    expect(parseTranslate("none")).toBeUndefined();
  });
});
