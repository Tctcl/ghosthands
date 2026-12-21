/**
 * Parser for messages the device sends on the control socket (scrcpy 5.1):
 *   0 clipboard:      u32 length, UTF-8 text
 *   1 clipboard ack:  u64 sequence
 *   2 uhid output:    u16 id, u16 length, data
 */

export type DeviceMessage =
  | { readonly type: "clipboard"; readonly text: string }
  | { readonly type: "ackClipboard"; readonly sequence: bigint }
  | { readonly type: "uhidOutput"; readonly id: number; readonly data: Uint8Array };

export class DeviceMessageParser {
  private buffer: Uint8Array = new Uint8Array(0);

  feed(chunk: Uint8Array): DeviceMessage[] {
    const merged = new Uint8Array(this.buffer.length + chunk.length);
    merged.set(this.buffer);
    merged.set(chunk, this.buffer.length);
    this.buffer = merged;

    const messages: DeviceMessage[] = [];
    for (;;) {
      const parsed = this.parseOne();
      if (parsed === undefined) return messages;
      messages.push(parsed.message);
      this.buffer = this.buffer.subarray(parsed.length);
    }
  }

  private parseOne(): { message: DeviceMessage; length: number } | undefined {
    const b = this.buffer;
    if (b.length < 1) return undefined;
    const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
    switch (b[0]) {
      case 0: {
        if (b.length < 5) return undefined;
        const size = view.getUint32(1);
        if (b.length < 5 + size) return undefined;
        return { message: { type: "clipboard", text: new TextDecoder().decode(b.subarray(5, 5 + size)) }, length: 5 + size };
      }
      case 1: {
        if (b.length < 9) return undefined;
        return { message: { type: "ackClipboard", sequence: view.getBigUint64(1) }, length: 9 };
      }
      case 2: {
        if (b.length < 5) return undefined;
        const size = view.getUint16(3);
        if (b.length < 5 + size) return undefined;
        return { message: { type: "uhidOutput", id: view.getUint16(1), data: b.slice(5, 5 + size) }, length: 5 + size };
      }
      default:
        throw new Error(`Unknown device message type ${b[0] ?? "?"}. Is scrcpy-server the pinned version?`);
    }
  }
}
