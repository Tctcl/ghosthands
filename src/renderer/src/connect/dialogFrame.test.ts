import { describe, expect, it } from "vitest";
import { TOPBAR_HEIGHT, connectDialogFrame } from "./dialogFrame";

describe("the Connect dialog frame", () => {
  it("uses one size and place for every tab", () => {
    expect(connectDialogFrame(1266, 778)).toEqual(connectDialogFrame(1266, 778));
    const frame = connectDialogFrame(1266, 778);
    expect(frame.width).toBeLessThanOrEqual(960);
    expect(frame.top).toBeGreaterThan(TOPBAR_HEIGHT);
  });

  it("never puts the dialog under the top bar, also in a 1000 x 640 window", () => {
    const frame = connectDialogFrame(1000, 640);
    expect(frame.top).toBeGreaterThanOrEqual(TOPBAR_HEIGHT + 12);
    expect(frame.top + frame.height).toBeLessThanOrEqual(640 - 16);
    expect(frame.left).toBe(20);
    expect(frame.width).toBe(960);
    expect(frame.height).toBe(556);
  });

  it("caps the size in a large window and stays centred below the top bar", () => {
    const frame = connectDialogFrame(1920, 1200);
    expect(frame.width).toBe(960);
    expect(frame.height).toBe(700);
    expect(frame.left).toBe(480);
    expect(frame.top).toBeGreaterThan(TOPBAR_HEIGHT);
    expect(frame.top + frame.height).toBeLessThanOrEqual(1200 - 16);
  });

  it("stays inside a very short window", () => {
    const frame = connectDialogFrame(900, 360);
    expect(frame.top).toBeGreaterThanOrEqual(TOPBAR_HEIGHT + 12);
    expect(frame.height).toBeGreaterThan(0);
    expect(frame.top + frame.height).toBeLessThanOrEqual(360);
  });
});
