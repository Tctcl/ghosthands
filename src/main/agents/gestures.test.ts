import { describe, expect, it } from "vitest";
import { AGENT_KEY_NAMES, AGENT_KEYS, linePath } from "./gestures.js";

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

describe("AGENT_KEYS", () => {
  it("lists every name with a key code", () => {
    expect(AGENT_KEY_NAMES).toContain("back");
    expect(AGENT_KEYS.recents).toBe(187);
  });
});
