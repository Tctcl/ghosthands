import { describe, expect, it } from "vitest";
import { CURSOR_LABEL_MS, placeCursor } from "./cursorPlacement";

const bounds = { width: 400, height: 300 };
const label = { width: 80, height: 18 };

describe("placing an agent cursor inside a panel", () => {
  it("keeps the mark at the point and the label on the right in the middle", () => {
    expect(placeCursor({ left: 150, top: 120 }, bounds, label)).toEqual({
      left: 150,
      top: 120,
      labelSide: "right",
      labelMaxWidth: 372,
    });
  });

  it("flips the label to the left at the right edge and clamps the mark inside", () => {
    const placed = placeCursor({ left: 398, top: 120 }, bounds, label);
    expect(placed.left).toBe(383);
    expect(placed.labelSide).toBe("left");
    // Label runs from left - 11 - width to left - 11.
    expect(placed.left - 11 - label.width).toBeGreaterThanOrEqual(0);
    expect(placed.left - 11).toBeLessThanOrEqual(bounds.width);
    expect(placed.left + 17).toBeLessThanOrEqual(bounds.width);
  });

  it("keeps the mark and label inside at the left, top and bottom edges", () => {
    const left = placeCursor({ left: -20, top: 150 }, bounds, label);
    expect(left.left).toBe(7);
    expect(left.labelSide).toBe("right");
    expect(left.left + 21 + label.width).toBeLessThanOrEqual(bounds.width);

    const top = placeCursor({ left: 100, top: -10 }, bounds, label);
    expect(top.top).toBe(2);
    const bottom = placeCursor({ left: 100, top: 500 }, bounds, label);
    expect(bottom.top).toBe(bounds.height - 30.5);
    expect(bottom.top + 30.5).toBeLessThanOrEqual(bounds.height);
  });

  it("caps a long label in a narrow panel and still keeps it inside", () => {
    const narrow = { width: 120, height: 100 };
    const placed = placeCursor({ left: 100, top: 50 }, narrow, { width: 200, height: 18 });
    expect(placed.labelMaxWidth).toBe(92);
    expect(placed.labelSide).toBe("left");
    expect(placed.left - 11 - placed.labelMaxWidth).toBeGreaterThanOrEqual(0);
    expect(placed.left + 17).toBeLessThanOrEqual(narrow.width);
  });

  it("keeps a cursor label for one and a half seconds", () => {
    expect(CURSOR_LABEL_MS).toBe(1500);
  });
});
