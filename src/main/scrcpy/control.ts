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
} as const;

export const KeyAction = { down: 0, up: 1 } as const;
export const MotionAction = { down: 0, up: 1, move: 2 } as const;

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
