import { describe, expect, it } from "vitest";
import { ShownScreens } from "./shown-screens.js";

describe("ShownScreens", () => {
  it("knows a screen is shown until its window hides it", () => {
    const shown = new ShownScreens();
    expect(shown.isShown("PIXEL")).toBe(false);
    shown.show(1, "PIXEL");
    expect(shown.isShown("PIXEL")).toBe(true);
    expect(shown.isShown("PIXEL", "room-1")).toBe(false);
    shown.hide(1, "PIXEL");
    expect(shown.isShown("PIXEL")).toBe(false);
  });

  it("returns only the screens no other window shows when a window reloads", () => {
    const shown = new ShownScreens();
    shown.show(1, "PIXEL");
    shown.show(2, "PIXEL");
    shown.show(1, "PIXEL", "room-1");
    expect(shown.forget(1)).toEqual([{ serial: "PIXEL", display: "room-1" }]);
    expect(shown.isShown("PIXEL")).toBe(true);
    expect(shown.forget(2)).toEqual([{ serial: "PIXEL", display: "main" }]);
  });
});
