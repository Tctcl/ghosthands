import type { MacroKey, MacroKeyModifiers } from "../../shared/macros.js";

/**
 * Encoders for scrcpy control messages (protocol of scrcpy 5.1), big-endian.
 * Positions are in video pixels; width and height must be the current video size,
 * or the server ignores the event.
 */

export const MessageType = {
  injectKeycode: 0,
  injectText: 1,
  injectTouch: 2,
  injectScroll: 3,
  backOrScreenOn: 4,
  uhidCreate: 12,
  uhidInput: 13,
  uhidDestroy: 14,
  setScreenPowerMode: 10,
  resetVideo: 17,
} as const;

export const KeyAction = { down: 0, up: 1 } as const;
export const MotionAction = { down: 0, up: 1, move: 2 } as const;

/** scrcpy's screen power modes: off keeps the phone's own panel dark; normal is 2 in scrcpy's enum. */
export const ScreenPowerMode = { off: 0, normal: 2 } as const;

/** Keeps the phone's own screen off or restores it, without sending a wake key. */
export function encodeSetScreenPowerMode(mode: number): Uint8Array {
  return new Uint8Array([MessageType.setScreenPowerMode, mode]);
}

/** Makes scrcpy start the video again: a new config packet, then a key frame. The session keeps running. */
export function encodeResetVideo(): Uint8Array {
  return new Uint8Array([MessageType.resetVideo]);
}

/** KEYCODE_WAKEUP: turns the screen on without unlocking it. */
export const KEYCODE_WAKEUP = 224;

/** scrcpy's pointer id for a generic finger (as opposed to the mouse, -1). */
export const POINTER_ID_GENERIC_FINGER = -2n;

/** Most bytes of UTF-8 text the server accepts in one inject-text message. */
export const INJECT_TEXT_MAX_BYTES = 300;

export interface Position {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

function writePosition(view: DataView, offset: number, p: Position): void {
  view.setInt32(offset, Math.round(p.x));
  view.setInt32(offset + 4, Math.round(p.y));
  view.setUint16(offset + 8, p.width);
  view.setUint16(offset + 10, p.height);
}

/** 0..1 as unsigned 16-bit fixed point; 1 is 0xffff. */
export function toU16FixedPoint(value: number): number {
  if (value >= 1) return 0xffff;
  if (value <= 0) return 0;
  return Math.round(value * 0x10000);
}

/** -1..1 as signed 16-bit fixed point; 1 is 0x7fff. */
export function toI16FixedPoint(value: number): number {
  if (value >= 1) return 0x7fff;
  if (value <= -1) return -0x8000;
  return Math.round(value * 0x8000);
}

export function encodeKeycode(action: number, keycode: number, repeat = 0, metaState = 0): Uint8Array {
  const bytes = new Uint8Array(14);
  const view = new DataView(bytes.buffer);
  view.setUint8(0, MessageType.injectKeycode);
  view.setUint8(1, action);
  view.setInt32(2, keycode);
  view.setInt32(6, repeat);
  view.setInt32(10, metaState);
  return bytes;
}

export function encodeTouch(
  action: number,
  position: Position,
  pressure: number,
  pointerId: bigint = POINTER_ID_GENERIC_FINGER,
): Uint8Array {
  const bytes = new Uint8Array(32);
  const view = new DataView(bytes.buffer);
  view.setUint8(0, MessageType.injectTouch);
  view.setUint8(1, action);
  view.setBigInt64(2, pointerId);
  writePosition(view, 10, position);
  view.setUint16(22, toU16FixedPoint(pressure));
  view.setInt32(24, 0); // action button
  view.setInt32(28, 0); // buttons
  return bytes;
}

/** Scroll amounts are in notches (one wheel step is 1), clamped to -16..16 by the protocol. */
export function encodeScroll(position: Position, horizontal: number, vertical: number): Uint8Array {
  const bytes = new Uint8Array(21);
  const view = new DataView(bytes.buffer);
  view.setUint8(0, MessageType.injectScroll);
  writePosition(view, 1, position);
  view.setInt16(13, toI16FixedPoint(horizontal / 16));
  view.setInt16(15, toI16FixedPoint(vertical / 16));
  view.setInt32(17, 0); // buttons
  return bytes;
}

/** One message per piece of text that fits the server's limit, split between characters. */
export function encodeText(text: string): Uint8Array[] {
  const encoder = new TextEncoder();
  const messages: Uint8Array[] = [];
  let piece = "";
  let pieceBytes = 0;
  const flush = () => {
    if (piece === "") return;
    const utf8 = encoder.encode(piece);
    const bytes = new Uint8Array(5 + utf8.length);
    const view = new DataView(bytes.buffer);
    view.setUint8(0, MessageType.injectText);
    view.setUint32(1, utf8.length);
    bytes.set(utf8, 5);
    messages.push(bytes);
    piece = "";
    pieceBytes = 0;
  };
  for (const char of text) {
    const size = encoder.encode(char).length;
    if (pieceBytes + size > INJECT_TEXT_MAX_BYTES) flush();
    piece += char;
    pieceBytes += size;
  }
  flush();
  return messages;
}

export const ClipboardMessageType = { get: 8, set: 9 } as const;

/** What the device presses before reading its clipboard: nothing, COPY or CUT. */
export const CopyKey = { none: 0, copy: 1, cut: 2 } as const;

/** Most bytes of clipboard text one message may carry (scrcpy: 256 KiB minus the header). */
export const CLIPBOARD_TEXT_MAX_BYTES = (1 << 18) - 14;

/** META_CTRL_ON | META_CTRL_LEFT_ON, for Ctrl shortcuts such as Ctrl+A. */
export const META_CTRL = 0x3000;

/** UTF-8 of `text`, cut at a character boundary so it fits `maxBytes`. */
export function utf8Truncated(text: string, maxBytes: number): Uint8Array {
  const encoder = new TextEncoder();
  const bytes = encoder.encode(text);
  if (bytes.length <= maxBytes) return bytes;
  let end = maxBytes;
  // Back up over UTF-8 continuation bytes (10xxxxxx) so no character is split.
  while (end > 0 && ((bytes[end] ?? 0) & 0xc0) === 0x80) end--;
  return bytes.subarray(0, end);
}

/** Sets the device clipboard; with `paste`, the device then presses PASTE (Android 7+). */
export function encodeSetClipboard(text: string, paste: boolean): Uint8Array {
  const utf8 = utf8Truncated(text, CLIPBOARD_TEXT_MAX_BYTES);
  const bytes = new Uint8Array(14 + utf8.length);
  const view = new DataView(bytes.buffer);
  view.setUint8(0, ClipboardMessageType.set);
  view.setBigUint64(1, 0n); // sequence 0: no acknowledgement wanted
  view.setUint8(9, paste ? 1 : 0);
  view.setUint32(10, utf8.length);
  bytes.set(utf8, 14);
  return bytes;
}

/** Asks the device for its clipboard, after pressing COPY or CUT if asked. It answers with a clipboard message. */
export function encodeGetClipboard(copyKey: number): Uint8Array {
  return new Uint8Array([ClipboardMessageType.get, copyKey]);
}

export const START_APP_MESSAGE_TYPE = 16;

/** Starts an app by package name, or by its label when prefixed with "?" (scrcpy 5.1). */
export function encodeStartApp(name: string): Uint8Array {
  const utf8 = utf8Truncated(name, 255);
  const bytes = new Uint8Array(2 + utf8.length);
  bytes[0] = START_APP_MESSAGE_TYPE;
  bytes[1] = utf8.length;
  bytes.set(utf8, 2);
  return bytes;
}

// ---- UHID keyboard ----

/** Scrcpy's HID id for a keyboard. */
export const HID_KEYBOARD_ID = 1;
export const HID_KEYBOARD_VENDOR_ID = 0x18d1;
export const HID_KEYBOARD_PRODUCT_ID = 0x0001;
export const HID_KEYBOARD_NAME = "Ghosthands keyboard";

/** HID modifier bits in the first byte of a keyboard report. */
export const HID_MODIFIER = { ctrl: 0x01, shift: 0x02, alt: 0x04, gui: 0x08 } as const;

/** The standard boot-keyboard HID report descriptor used by scrcpy. */
export const HID_KEYBOARD_REPORT_DESCRIPTOR: readonly number[] = [
  0x05, 0x01, 0x09, 0x06, 0xa1, 0x01, 0x05, 0x07, 0x19, 0xe0, 0x29, 0xe7, 0x15, 0x00, 0x25, 0x01,
  0x75, 0x01, 0x95, 0x08, 0x81, 0x02, 0x75, 0x08, 0x95, 0x01, 0x81, 0x01, 0x05, 0x08, 0x19, 0x01,
  0x29, 0x05, 0x75, 0x01, 0x95, 0x05, 0x91, 0x02, 0x75, 0x03, 0x95, 0x01, 0x91, 0x01, 0x05, 0x07,
  0x19, 0x00, 0x29, 0x65, 0x15, 0x00, 0x25, 0x65, 0x75, 0x08, 0x95, 0x06, 0x81, 0x00, 0xc0,
];

const HID_MAX_KEYS = 6;
const HID_KEYBOARD_INPUT_SIZE = 8;

/** Creates a UHID device on the phone; the server forwards it to Android's kernel as a real keyboard. */
export function encodeUhidCreate(
  id: number,
  vendorId: number,
  productId: number,
  name: string,
  reportDesc: readonly number[],
): Uint8Array {
  const nameBytes = utf8Truncated(name, 127);
  const desc = Uint8Array.from(reportDesc);
  const bytes = new Uint8Array(1 + 2 + 2 + 2 + 1 + nameBytes.length + 2 + desc.length);
  const view = new DataView(bytes.buffer);
  view.setUint8(0, MessageType.uhidCreate);
  view.setUint16(1, id);
  view.setUint16(3, vendorId);
  view.setUint16(5, productId);
  view.setUint8(7, nameBytes.length);
  bytes.set(nameBytes, 8);
  const descLengthAt = 8 + nameBytes.length;
  view.setUint16(descLengthAt, desc.length);
  bytes.set(desc, descLengthAt + 2);
  return bytes;
}

/** Sends one raw HID input report to a UHID device. */
export function encodeUhidInput(id: number, data: readonly number[]): Uint8Array {
  const bytes = new Uint8Array(5 + data.length);
  const view = new DataView(bytes.buffer);
  view.setUint8(0, MessageType.uhidInput);
  view.setUint16(1, id);
  view.setUint16(3, data.length);
  bytes.set(data, 5);
  return bytes;
}

export function encodeUhidDestroy(id: number): Uint8Array {
  const bytes = new Uint8Array(3);
  const view = new DataView(bytes.buffer);
  view.setUint8(0, MessageType.uhidDestroy);
  view.setUint16(1, id);
  return bytes;
}

/** Creates Ghosthands' standard UHID keyboard. */
export function encodeKeyboardCreate(): Uint8Array {
  return encodeUhidCreate(
    HID_KEYBOARD_ID,
    HID_KEYBOARD_VENDOR_ID,
    HID_KEYBOARD_PRODUCT_ID,
    HID_KEYBOARD_NAME,
    HID_KEYBOARD_REPORT_DESCRIPTOR,
  );
}

/**
 * One 8-byte HID keyboard report: modifiers, reserved byte, then up to six key usages.
 * More than six pressed keys become the USB rollover error state.
 */
export function encodeHidKeyboardReport(modifiers: number, usages: readonly number[]): Uint8Array {
  const bytes = new Uint8Array(HID_KEYBOARD_INPUT_SIZE);
  bytes[0] = modifiers & 0xff;
  if (usages.length > HID_MAX_KEYS) {
    for (let i = 2; i < HID_KEYBOARD_INPUT_SIZE; i++) bytes[i] = 0x01;
    return bytes;
  }
  for (const [i, usage] of usages.entries()) {
    bytes[2 + i] = usage & 0xff;
  }
  return bytes;
}

export function hidModifierByte(modifiers?: MacroKeyModifiers): number {
  let value = 0;
  if (modifiers?.ctrl === true) value |= HID_MODIFIER.ctrl;
  if (modifiers?.alt === true) value |= HID_MODIFIER.alt;
  if (modifiers?.shift === true) value |= HID_MODIFIER.shift;
  return value;
}

const HID_KEY_USAGE: Readonly<Record<MacroKey, number>> = {
  back: 0x29,
  home: 0x4b,
  recents: 0x65,
  enter: 0x28,
  backspace: 0x2a,
  delete: 0x4d,
  tab: 0x2b,
  escape: 0x29,
  up: 0x53,
  down: 0x52,
  left: 0x51,
  right: 0x50,
  page_up: 0x4c,
  page_down: 0x4f,
  move_home: 0x4b,
  move_end: 0x4e,
  search: 0x65,
  menu: 0x65,
};

export function hidUsageForKey(key: MacroKey): number {
  return HID_KEY_USAGE[key];
}

const HID_SHIFTED_SYMBOLS: Readonly<Record<string, string>> = {
  "!": "1",
  "@": "2",
  "#": "3",
  $: "4",
  "%": "5",
  "^": "6",
  "&": "7",
  "*": "8",
  "(": "9",
  ")": "0",
  _: "-",
  "+": "=",
  "{": "[",
  "}": "]",
  "|": "\\",
  ":": ";",
  '"': "'",
  "~": "`",
  "<": ",",
  ">": ".",
  "?": "/",
};

const HID_PLAIN_SYMBOLS: Readonly<Record<string, number>> = {
  "-": 0x2d,
  "=": 0x2e,
  "[": 0x2f,
  "]": 0x30,
  "\\": 0x31,
  ";": 0x33,
  "'": 0x34,
  "`": 0x35,
  ",": 0x36,
  ".": 0x37,
  "/": 0x38,
};

/** HID usage and Shift for one printable ASCII character, or undefined when there is none. */
export function hidUsageForChar(char: string): { readonly usage: number; readonly shift: boolean } | undefined {
  if (char.length !== 1) return undefined;
  if (char >= "a" && char <= "z") return { usage: 0x04 + char.charCodeAt(0) - 97, shift: false };
  if (char >= "A" && char <= "Z") return { usage: 0x04 + char.charCodeAt(0) - 65, shift: true };
  if (char >= "1" && char <= "9") return { usage: 0x1e + char.charCodeAt(0) - 49, shift: false };
  if (char === "0") return { usage: 0x27, shift: false };
  if (char === " ") return { usage: 0x2c, shift: false };
  if (char === "\n" || char === "\r") return { usage: 0x28, shift: false };
  if (char === "\t") return { usage: 0x2b, shift: false };
  const plain = HID_PLAIN_SYMBOLS[char];
  if (plain !== undefined) return { usage: plain, shift: false };
  const shiftedBase = HID_SHIFTED_SYMBOLS[char];
  if (shiftedBase !== undefined) {
    const base = hidUsageForChar(shiftedBase);
    return base === undefined ? undefined : { usage: base.usage, shift: true };
  }
  return undefined;
}

/** UHID input messages pressing and releasing one key, with optional modifiers. */
export function encodeHidKey(key: MacroKey, modifiers?: MacroKeyModifiers): Uint8Array[] {
  const mod = hidModifierByte(modifiers);
  return [
    encodeUhidInput(HID_KEYBOARD_ID, [...encodeHidKeyboardReport(mod, [hidUsageForKey(key)])]),
    encodeUhidInput(HID_KEYBOARD_ID, [...encodeHidKeyboardReport(0, [])]),
  ];
}

/** UHID input messages typing printable ASCII text, one character at a time. Unsupported characters are skipped. */
export function encodeHidText(text: string): Uint8Array[] {
  const messages: Uint8Array[] = [];
  for (const char of text) {
    const mapped = hidUsageForChar(char);
    if (mapped === undefined) continue;
    messages.push(
      encodeUhidInput(HID_KEYBOARD_ID, [
        ...encodeHidKeyboardReport(mapped.shift ? HID_MODIFIER.shift : 0, [mapped.usage]),
      ]),
    );
    messages.push(encodeUhidInput(HID_KEYBOARD_ID, [...encodeHidKeyboardReport(0, [])]));
  }
  return messages;
}
