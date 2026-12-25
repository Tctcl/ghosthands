import { describe, expect, it } from "vitest";
import { CURSOR_COLORS, colorOfSlot, slotOfColor } from "./cursors.js";

describe("cursor colours", () => {
  it("map to a slot and back", () => {
    for (const color of CURSOR_COLORS) expect(colorOfSlot(slotOfColor(color))).toBe(color);
    expect(slotOfColor("mint")).toBe(1);
    expect(colorOfSlot(99)).toBe("mint");
  });
});
