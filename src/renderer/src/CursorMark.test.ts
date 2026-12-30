import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  CURSOR_FACE_SHAPES,
  CURSOR_HAT_SHAPES,
  CURSOR_VIEWBOX,
  GHOST_SHAPES,
  type CursorShape,
} from "../../shared/cursor-shape.js";
import { CURSOR_FACES, CURSOR_HATS, type CursorLook } from "../../shared/cursors.js";
import { CursorMark } from "./CursorMark";

function mark(look: CursorLook, slot = 3): string {
  return renderToStaticMarkup(createElement(CursorMark, { slot, look }));
}

function shapeNeedles(shape: CursorShape): string[] {
  if (shape.kind === "group") return shape.children.flatMap(shapeNeedles);
  switch (shape.kind) {
    case "path":
      return [`d="${shape.d}"`];
    case "rect":
      return [`<rect`, `x="${shape.x}"`, `y="${shape.y}"`, `width="${shape.width}"`, `height="${shape.height}"`];
    case "circle":
      return [`<circle`, `cx="${shape.cx}"`, `cy="${shape.cy}"`, `r="${shape.r}"`];
    case "ellipse":
      return [`<ellipse`, `cx="${shape.cx}"`, `cy="${shape.cy}"`, `rx="${shape.rx}"`, `ry="${shape.ry}"`];
  }
}

function count(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

describe("CursorMark", () => {
  it("draws from the shared shape data", () => {
    const problems: string[] = [];
    for (const face of CURSOR_FACES) {
      for (const hat of CURSOR_HATS) {
        const look: CursorLook = { face, hat };
        const html = mark(look);
        const where = `${face}/${hat}`;
        for (const required of [`viewBox="${CURSOR_VIEWBOX}"`, 'class="outline"', 'style="fill:var(--agent-3)"', 'class="eyes"']) {
          if (!html.includes(required)) problems.push(`${where}: missing ${required}`);
        }
        for (const needle of GHOST_SHAPES.flatMap(shapeNeedles)) {
          if (count(html, needle) < 2) problems.push(`${where}: ghost ${needle} should appear twice`);
        }
        for (const needle of CURSOR_FACE_SHAPES[face].flatMap(shapeNeedles)) {
          if (!html.includes(needle)) problems.push(`${where}: missing eye ${needle}`);
        }
        if (hat === "none") {
          if (html.includes('class="hat"')) problems.push(`${where}: unexpected hat`);
        } else {
          if (!html.includes('class="hat"')) problems.push(`${where}: missing hat group`);
          for (const needle of CURSOR_HAT_SHAPES[hat].flatMap(shapeNeedles)) {
            if (!html.includes(needle)) problems.push(`${where}: missing hat ${needle}`);
          }
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it("keeps the ghost, eyes, hat colours and faces of the original mark", () => {
    const html = mark({ face: "love", hat: "flower" });
    expect(html).toContain("M14 38A18 18 0 0 1 50 38V52A6 6 0 0 1 38 52A6 6 0 0 1 26 52A6 6 0 0 1 14 52Z");
    expect(html).toContain("M27 44.500l-4.2-4.300a2.5 2.5 0 0 1 4.2-2.7 2.5 2.5 0 0 1 4.2 2.700z");
    expect(html).toContain('fill="var(--agent-4)"');
    expect(html).toContain('transform="rotate(288 43 16)"');
    expect(html).toContain('fill="var(--agent-2)"');

    const halo = mark({ face: "normal", hat: "halo" });
    expect(halo).toContain('stroke-width="6"');
    expect(halo).toContain('stroke="var(--agent-2)"');
    expect(halo).toContain('class="blink"');
    expect(halo).toContain('stroke-width="3"');

    const cool = mark({ face: "cool", hat: "none" });
    expect(cool).toContain("M20.5 36.500h23v3a4.7 4.7 0 0 1-9.5 1h-4a4.7 4.7 0 0 1-9.5-1z");
    const wink = mark({ face: "wink", hat: "none" });
    expect(wink).toContain('class="line"');
  });
});
