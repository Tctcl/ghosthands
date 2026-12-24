import { describe, expect, it } from "vitest";
import { combinedRects, COMBINED_LAYOUTS } from "./combined-layout.js";

const OUT = { width: 1280, height: 720 };
const PHONE = { width: 1080, height: 2400 };
const CAMERA = { width: 1920, height: 1080 };

describe("combinedRects", () => {
  it("keeps every picture inside the output and in its own shape", () => {
    for (const { id } of COMBINED_LAYOUTS) {
      for (let count = 1; count <= 6; count += 1) {
        const sizes = Array.from({ length: count }, (_item, index) => (index % 2 === 0 ? PHONE : CAMERA));
        const rects = combinedRects(id, sizes, OUT);
        expect(rects).toHaveLength(count);
        rects.forEach((rect, index) => {
          expect(rect.x).toBeGreaterThanOrEqual(0);
          expect(rect.y).toBeGreaterThanOrEqual(0);
          expect(rect.x + rect.width).toBeLessThanOrEqual(OUT.width);
          expect(rect.y + rect.height).toBeLessThanOrEqual(OUT.height);
          const size = sizes[index] ?? PHONE;
          expect(Math.abs(rect.width / rect.height - size.width / size.height)).toBeLessThan(0.03);
        });
      }
    }
  });

  it("puts side by side pictures next to each other without overlap", () => {
    const [first, second] = combinedRects("side", [CAMERA, CAMERA], OUT);
    expect((first?.x ?? 0) + (first?.width ?? 0)).toBeLessThan(second?.x ?? 0);
  });

  it("fills the picture with the first source and puts the second in the corner", () => {
    const [first, second] = combinedRects("corner", [CAMERA, CAMERA], OUT);
    expect(first).toEqual({ x: 0, y: 0, ...OUT });
    expect((second?.x ?? 0) + (second?.width ?? 0)).toBe(OUT.width - 16);
    expect((second?.y ?? 0) + (second?.height ?? 0)).toBe(OUT.height - 16);
  });
});
