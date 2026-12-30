import { describe, expect, it } from "vitest";
import { pagePoint } from "../../browsers/inputEvents";
import { fitPicture } from "./geometry";

describe("fitting a picture in a panel", () => {
  it("keeps the picture's shape, as large as fits, centred", () => {
    expect(fitPicture({ width: 800, height: 800 }, { width: 1280, height: 800 })).toEqual({
      left: 0,
      top: 150,
      width: 800,
      height: 500,
    });
    expect(fitPicture({ width: 1200, height: 500 }, { width: 1280, height: 800 })).toEqual({
      left: 200,
      top: 0,
      width: 800,
      height: 500,
    });
    expect(fitPicture({ width: 0, height: 500 }, { width: 1280, height: 800 })).toEqual({
      left: 0,
      top: 0,
      width: 0,
      height: 0,
    });
  });
});

describe("mouse positions with empty space around the picture", () => {
  it("maps positions to the page when the empty space is at the sides", () => {
    const area = { left: 120, top: 60, width: 1200, height: 600 };
    const page = { width: 1280, height: 800 };
    const fitted = fitPicture(area, page);
    // The area is wider than the page, so the picture fills the height and leaves 120px clear on each side.
    expect(fitted).toEqual({ left: 120, top: 0, width: 960, height: 600 });
    const box = {
      left: area.left + fitted.left,
      top: area.top + fitted.top,
      width: fitted.width,
      height: fitted.height,
    };
    expect(pagePoint({ clientX: box.left + box.width / 4, clientY: box.top + box.height / 4 }, box, page)).toEqual({
      x: 320,
      y: 200,
    });
    // The overlay covers only the picture, so the empty space beside it is not part of a click on the page.
    expect(box.left).toBeGreaterThan(area.left);
  });

  it("maps positions to the page when the empty space is above and below", () => {
    const area = { left: 30, top: 10, width: 400, height: 600 };
    const page = { width: 1280, height: 800 };
    const fitted = fitPicture(area, page);
    expect(fitted).toEqual({ left: 0, top: 175, width: 400, height: 250 });
    const box = {
      left: area.left + fitted.left,
      top: area.top + fitted.top,
      width: fitted.width,
      height: fitted.height,
    };
    expect(pagePoint({ clientX: box.left + box.width * 0.75, clientY: box.top + box.height * 0.5 }, box, page)).toEqual({
      x: 960,
      y: 400,
    });
    expect(box.top).toBeGreaterThan(area.top);
  });
});
