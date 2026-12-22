import { describe, expect, it } from "vitest";
import {
  CopyKey,
  encodeStartApp,
  encodeGetClipboard,
  encodeHidKey,
  encodeHidKeyboardReport,
  encodeHidText,
  encodeKeyboardCreate,
  encodeKeycode,
  encodeSetClipboard,
  encodeUhidCreate,
  encodeUhidDestroy,
  encodeUhidInput,
  HID_KEYBOARD_ID,
  HID_KEYBOARD_NAME,
  HID_KEYBOARD_REPORT_DESCRIPTOR,
  HID_MODIFIER,
  hidUsageForChar,
  utf8Truncated,
  encodeScroll,
  encodeSetScreenPowerMode,
  encodeText,
  encodeTouch,
  INJECT_TEXT_MAX_BYTES,
  KEYCODE_WAKEUP,
  KeyAction,
  MotionAction,
  ScreenPowerMode,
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

describe("encodeSetScreenPowerMode", () => {
  it("writes scrcpy's screen power mode message without a wake key", () => {
    expect(hex(encodeSetScreenPowerMode(ScreenPowerMode.off))).toBe("0a00");
    expect(hex(encodeSetScreenPowerMode(ScreenPowerMode.normal))).toBe("0a02");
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

describe("UHID keyboard messages", () => {
  it("creates a UHID keyboard with id, vendor, product, name and report descriptor", () => {
    const bytes = encodeKeyboardCreate();
    expect(bytes[0]).toBe(12);
    expect(Buffer.from(bytes).readUInt16BE(1)).toBe(HID_KEYBOARD_ID);
    expect(bytes[7]).toBe(HID_KEYBOARD_NAME.length);
    expect(Buffer.from(bytes).subarray(8, 8 + HID_KEYBOARD_NAME.length).toString("utf8")).toBe(HID_KEYBOARD_NAME);
    const descAt = 8 + HID_KEYBOARD_NAME.length;
    expect(Buffer.from(bytes).readUInt16BE(descAt)).toBe(HID_KEYBOARD_REPORT_DESCRIPTOR.length);
    expect([...bytes.subarray(descAt + 2)]).toEqual([...HID_KEYBOARD_REPORT_DESCRIPTOR]);
  });

  it("truncates long names and encodes input and destroy messages", () => {
    const created = encodeUhidCreate(2, 0x18d1, 0x0002, "x".repeat(200), [0x05, 0x01]);
    expect(created[7]).toBe(127);
    expect(hex(encodeUhidInput(1, [0x02, 0, 0x04, 0, 0, 0, 0, 0]))).toBe(
      fields("0d", "0001", "0008", "0200040000000000"),
    );
    expect(hex(encodeUhidDestroy(1))).toBe(fields("0e", "0001"));
  });

  it("writes 8-byte HID reports with modifiers, keys and rollover", () => {
    expect(hex(encodeHidKeyboardReport(0, []))).toBe("0000000000000000");
    expect(hex(encodeHidKeyboardReport(HID_MODIFIER.alt, [0x53]))).toBe("0400530000000000");
    expect(hex(encodeHidKeyboardReport(0, [1, 2, 3, 4, 5, 6, 7]))).toBe("0000010101010101");
  });

  it("encodes Alt+Right arrow and digits for a PIN as UHID input messages", () => {
    expect(encodeHidKey("right", { alt: true }).map(hex)).toEqual([
      "0d000100080400500000000000",
      "0d000100080000000000000000",
    ]);
    expect(encodeHidText("12aA").map(hex)).toEqual([
      "0d0001000800001e0000000000",
      "0d000100080000000000000000",
      "0d0001000800001f0000000000",
      "0d000100080000000000000000",
      "0d000100080000040000000000",
      "0d000100080000000000000000",
      "0d000100080200040000000000",
      "0d000100080000000000000000",
    ]);
    expect(hidUsageForChar("?")).toEqual({ usage: 0x38, shift: true });
    expect(hidUsageForChar("€")).toBeUndefined();
  });
});
