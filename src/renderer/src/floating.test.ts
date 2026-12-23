import { describe, expect, it } from "vitest";
import { floatingPosition } from "./floating";

const viewport = { width: 1000, height: 800 };
const menu = { width: 200, height: 240 };
const box = (left: number, top: number, size = 30) => ({ left, top, right: left + size, bottom: top + size });

describe("floatingPosition", () => {
  it("opens on the preferred side, lined up with the button", () => {
    expect(floatingPosition(box(500, 700), menu, viewport, "top")).toEqual({ left: 330, top: 452 });
    expect(floatingPosition(box(500, 40), menu, viewport, "bottom")).toEqual({ left: 330, top: 78 });
    expect(floatingPosition(box(10, 100), menu, viewport, "right")).toEqual({ left: 48, top: 100 });
  });

  it("flips when the preferred side has no room", () => {
    expect(floatingPosition(box(500, 100), menu, viewport, "top").top).toBe(138);
    expect(floatingPosition(box(500, 700), menu, viewport, "bottom").top).toBe(452);
  });

  it("never leaves the window", () => {
    expect(floatingPosition(box(20, 400), menu, viewport, "top").left).toBe(8);
    expect(floatingPosition(box(10, 760), menu, viewport, "right").top).toBe(552);
    expect(floatingPosition(box(500, 150), menu, { width: 1000, height: 320 }, "top").top).toBe(8);
  });
});
