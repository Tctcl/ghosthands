import { describe, expect, it } from "vitest";
import { findAgain, type ListedElement } from "./listed.js";

const element = (text: string, y: number, more: Partial<ListedElement> = {}): ListedElement => ({ text, desc: "", id: "", class: "Button", center: { x: 300, y }, ...more });
const page = [element("Title", 50), element("Save", 200), element("Cancel", 300), element("Help", 400)];

describe("findAgain", () => {
  it("finds an element that stayed", () => {
    expect(findAgain(page, 2, page)).toEqual({ x: 300, y: 200 });
  });

  it("follows an element that a banner pushed down", () => {
    const now = [element("No internet", 40), ...page.map((e) => ({ ...e, center: { x: 300, y: e.center.y + 80 } }))];
    expect(findAgain(page, 2, now)).toEqual({ x: 300, y: 280 });
  });

  it("refuses the same button on another screen", () => {
    expect(findAgain(page, 2, [element("Delete everything?", 50), element("Save", 200), element("No", 300)])).toBeUndefined();
  });

  it("refuses an element that is gone or reads differently now", () => {
    expect(findAgain(page, 2, page.filter((e) => e.text !== "Save"))).toBeUndefined();
    expect(findAgain(page, 2, page.map((e) => (e.text === "Save" ? { ...e, text: "Buy" } : e)))).toBeUndefined();
  });

  it("refuses equal buttons once one of them came or went", () => {
    const list = [element("Title", 50), element("Delete", 200), element("Delete", 300), element("Delete", 400)];
    expect(findAgain(list, 3, list)).toEqual({ x: 300, y: 300 });
    expect(findAgain(list, 3, list.slice(0, 3))).toBeUndefined();
    const scrolled = list.map((e, i) => (i === 0 ? e : { ...e, center: { x: 300, y: e.center.y - 50 } }));
    expect(findAgain(list, 3, scrolled)).toBeUndefined();
  });
});
