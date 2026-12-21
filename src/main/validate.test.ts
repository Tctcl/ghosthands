import { describe, expect, it } from "vitest";
import { screenInputSchema, serialSchema } from "./validate.js";

describe("serialSchema", () => {
  it.each(["3A281FDH2000QS", "192.168.1.5:5555", "emulator-5554", "adb-3A281FDH-AbCdEf._adb-tls-connect._tcp"])(
    "accepts %s",
    (serial) => expect(serialSchema.safeParse(serial).success).toBe(true),
  );

  it.each(["", "a b", "x;rm -rf /", "$(id)", "a".repeat(201)])("rejects %j", (serial) => {
    expect(serialSchema.safeParse(serial).success).toBe(false);
  });
});

describe("screenInputSchema", () => {
  it("accepts each kind of input", () => {
    for (const input of [
      { kind: "touch", action: "down", x: 1, y: 2 },
      { kind: "scroll", x: 1, y: 2, dx: 0, dy: -1 },
      { kind: "key", keycode: 4, ctrl: false },
      { kind: "clipboard", action: "paste" },
      { kind: "text", text: "hello" },
    ]) {
      expect(screenInputSchema.safeParse(input).success).toBe(true);
    }
  });

  it("rejects malformed input", () => {
    for (const input of [
      { kind: "touch", action: "press", x: 1, y: 2 },
      { kind: "touch", action: "down", x: -1, y: 2 },
      { kind: "touch", action: "down", x: Number.NaN, y: 2 },
      { kind: "scroll", x: 1, y: 2, dx: 0, dy: 100 },
      { kind: "key", keycode: 4.5, ctrl: false },
      { kind: "key", keycode: 4 },
      { kind: "clipboard", action: "read" },
      { kind: "text", text: "" },
      { kind: "shell", command: "reboot" },
      "touch",
    ]) {
      expect(screenInputSchema.safeParse(input).success).toBe(false);
    }
  });
});
