import { describe, expect, it } from "vitest";
import {
  CopyKey,
  encodeStartApp,
  encodeGetClipboard,
  encodeKeycode,
  encodeSetClipboard,
  utf8Truncated,
  encodeScroll,
  encodeText,
  encodeTouch,
  INJECT_TEXT_MAX_BYTES,
  KEYCODE_WAKEUP,
  KeyAction,
  MotionAction,
  toI16FixedPoint,
  toU16FixedPoint,
} from "./control.js";

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");
/** Joins hex fields, written apart so each protocol field is readable. */
const fields = (...parts: string[]) => parts.join("");
const screen = { width: 1080, height: 2400 };

describe("fixed point", () => {
  it("encodes 0..1 unsigned and -1..1 signed like scrcpy", () => {
    expect(toU16FixedPoint(1)).toBe(0xffff);
    expect(toU16FixedPoint(0.5)).toBe(0x8000);
    expect(toU16FixedPoint(0)).toBe(0);
    expect(toI16FixedPoint(1)).toBe(0x7fff);
    expect(toI16FixedPoint(-1)).toBe(-0x8000);
    expect(toI16FixedPoint(0.5)).toBe(0x4000);
  });
});

describe("encodeKeycode", () => {
  it("writes type, action, keycode, repeat and meta state", () => {
    expect(hex(encodeKeycode(KeyAction.up, 4, 1, 0x41))).toBe(fields("00", "01", "00000004", "00000001", "00000041"));
  });

  it("encodes KEYCODE_WAKEUP as Android's 224", () => {
    expect(KEYCODE_WAKEUP).toBe(224);
    expect(hex(encodeKeycode(KeyAction.down, KEYCODE_WAKEUP))).toBe(fields("00", "00", "000000e0", "00000000", "00000000"));
  });
});

describe("encodeTouch", () => {
  it("writes a 32-byte touch with the generic finger pointer", () => {
    const bytes = encodeTouch(MotionAction.down, { x: 100, y: 200, ...screen }, 1);
    expect(bytes.length).toBe(32);
    expect(hex(bytes)).toBe(
      fields("02", "00", "fffffffffffffffe", "00000064", "000000c8", "0438", "0960", "ffff", "00000000", "00000000"),
    );
  });

  it("rounds positions and sends zero pressure on up", () => {
    const bytes = encodeTouch(MotionAction.up, { x: 10.6, y: 0.2, ...screen }, 0);
    expect(hex(bytes.subarray(10, 18))).toBe(fields("0000000b", "00000000"));
    expect(hex(bytes.subarray(22, 24))).toBe("0000");
  });

  it("writes distinct pointer ids for multi-touch", () => {
    const first = encodeTouch(MotionAction.down, { x: 100, y: 200, ...screen }, 1, 0n);
    const second = encodeTouch(MotionAction.down, { x: 300, y: 400, ...screen }, 1, 7n);
    expect(hex(first.subarray(2, 10))).toBe("0000000000000000");
    expect(hex(second.subarray(2, 10))).toBe("0000000000000007");
  });
});

describe("encodeScroll", () => {
  it("writes a 21-byte scroll with amounts divided by 16", () => {
    const bytes = encodeScroll({ x: 1, y: 2, ...screen }, 0, -1);
    expect(bytes.length).toBe(21);
    expect(hex(bytes)).toBe(fields("03", "00000001", "00000002", "0438", "0960", "0000", "f800", "00000000"));
  });
});

describe("encodeText", () => {
  it("writes the length and UTF-8 bytes", () => {
    const [message] = encodeText("hé");
    expect(message === undefined ? "" : hex(message)).toBe(fields("01", "00000003", "68c3a9"));
  });

  it("splits long text without cutting a character", () => {
    const text = "a".repeat(INJECT_TEXT_MAX_BYTES - 1) + "€b";
    const messages = encodeText(text);
    expect(messages.length).toBe(2);
    const decoded = messages.map((m) => new TextDecoder().decode(m.subarray(5))).join("");
    expect(decoded).toBe(text);
    expect(messages.every((m) => m.length - 5 <= INJECT_TEXT_MAX_BYTES)).toBe(true);
  });

  it("sends nothing for empty text", () => {
    expect(encodeText("")).toEqual([]);
  });
});

describe("clipboard messages", () => {
  it("sets the clipboard and asks for paste", () => {
    expect(hex(encodeSetClipboard("hé", true))).toBe(fields("09", "0000000000000000", "01", "00000003", "68c3a9"));
  });

  it("asks for the clipboard after pressing COPY", () => {
    expect(hex(encodeGetClipboard(CopyKey.copy))).toBe("0801");
  });

  it("truncates without splitting a character", () => {
    expect(utf8Truncated("aé", 2)).toEqual(new Uint8Array([0x61]));
    expect(utf8Truncated("aé", 3)).toEqual(new Uint8Array([0x61, 0xc3, 0xa9]));
    expect(utf8Truncated("€", 2)).toEqual(new Uint8Array([]));
  });
});

describe("encodeStartApp", () => {
  it("writes the type, a one-byte length and the name", () => {
    expect(hex(encodeStartApp("com.android.chrome"))).toBe(`1012${Buffer.from("com.android.chrome").toString("hex")}`);
  });
});
