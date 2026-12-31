import { describe, expect, it } from "vitest";
import { heldValue, optionIndex, parsePress, tidy } from "./pure.js";

describe("page pure helpers", () => {
  it("says how long a cut value really is", () => {
    expect(heldValue(" Ada ")).toEqual({ value: "Ada" });
    expect(heldValue("")).toEqual({});
    expect(heldValue("x".repeat(231))).toEqual({ value: "x".repeat(200), length: 231 });
  });

  it("collapses whitespace and cuts names like Chrome's snapshot", () => {
    expect(tidy("  Ada \n  Lovelace  ")).toBe("Ada Lovelace");
    expect(tidy("x".repeat(300))).toHaveLength(200);
    expect(tidy(42)).toBe("42");
    expect(tidy(undefined)).toBe("");
  });

  it("parses named keys and single characters, with Shift, and nothing that could paste", () => {
    expect(parsePress("Enter", false)).toMatchObject({ key: "Enter", code: "Enter", keyCode: 13, shift: false });
    expect(parsePress("Space", false)).toMatchObject({ key: " ", code: "Space", keyCode: 32, text: " " });
    expect(parsePress("Tab", true)).toMatchObject({ key: "Tab", code: "Tab", shift: true });
    expect(parsePress("a", false)).toMatchObject({ key: "a", code: "KeyA", keyCode: 65, text: "a", shift: false });
    expect(parsePress("a", true)).toMatchObject({ key: "A", code: "KeyA", keyCode: 65, text: "A", shift: true });
    expect(parsePress("7", false)).toMatchObject({ key: "7", code: "Digit7", keyCode: 55, text: "7" });
    expect(parsePress("ü", false)).toMatchObject({ key: "ü", code: "", text: "ü" });
    expect(parsePress("Shift+Tab", false)).toMatchObject({ key: "Tab", shift: true });
    for (const key of ["Control+V", "Ctrl+v", "F12", "toString", ""]) expect(parsePress(key, false)).toBeUndefined();
  });

  it("picks options the way CHOOSE does: enabled, by label or value", () => {
    const names = ["Small", "Medium", "Huge"];
    const values = ["s", "m", "h"];
    const disabled = [false, false, true];
    expect(optionIndex(names, values, disabled, "Medium")).toBe(1);
    expect(optionIndex(names, values, disabled, "m")).toBe(1);
    expect(optionIndex(names, values, disabled, "Huge")).toBe(-1);
    expect(optionIndex(names, values, disabled, "Missing")).toBe(-1);
  });
});
