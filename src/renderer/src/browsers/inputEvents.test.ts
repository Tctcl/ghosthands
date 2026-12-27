import { describe, expect, it } from "vitest";
import { browserInputSchema } from "../../../shared/browsers.js";
import { keyInput, pagePoint, type PressedKey } from "./inputEvents";

const pressed = (key: string, more: Partial<PressedKey> = {}): PressedKey => ({
  key, code: "", keyCode: 0, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, repeat: false, ...more,
});

describe("the user's input in a browser's panel", () => {
  it("sends keys as the main process accepts them", () => {
    for (const key of ["a", "ü", "Enter", "Tab", "Shift"]) expect(browserInputSchema.safeParse(keyInput(pressed(key), "down")).success).toBe(true);
    expect(keyInput(pressed("A", { shiftKey: true }), "up")).toMatchObject({ kind: "key", action: "up", modifiers: 8 });
  });

  it("keeps the clipboard shortcuts away from the page, but not AltGr letters", () => {
    expect(keyInput(pressed("v", { ctrlKey: true }), "down")).toEqual({ kind: "clipboard", action: "paste" });
    expect(keyInput(pressed("c", { metaKey: true }), "down")).toEqual({ kind: "clipboard", action: "copy" });
    expect(keyInput(pressed("v", { ctrlKey: true }), "up")).toBeUndefined();
    expect(keyInput(pressed("v", { ctrlKey: true, altKey: true }), "down")).toMatchObject({ kind: "key", key: "v" });
  });

  it("waits for the letter after a dead key", () => {
    expect(keyInput(pressed("Dead"), "down")).toBeUndefined();
  });

  it("finds the place on the page, whatever size the panel has", () => {
    const box = { left: 100, top: 50, width: 640, height: 400 };
    const page = { width: 1280, height: 800 };
    expect(pagePoint({ clientX: 420, clientY: 250 }, box, page)).toEqual({ x: 640, y: 400 });
    expect(pagePoint({ clientX: 9_000, clientY: 0 }, box, page)).toEqual({ x: 1279, y: 0 });
    expect(pagePoint({ clientX: 1, clientY: 1 }, { ...box, width: 0 }, page)).toBeUndefined();
  });
});
