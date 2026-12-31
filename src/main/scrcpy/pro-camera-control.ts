import { proAnswerSchema, type ProAnswer, type ProCommand } from "../../shared/pro-camera.js";

/** Control socket framing of ProCameraServer: one byte type, int32 big-endian length, bytes. */
export const PRO_CONTROL_JSON = 0x4a; // "J"
export const PRO_CONTROL_PICTURE = 0x50; // "P"
export const MAX_PRO_CONTROL_JSON_BYTES = 64 * 1024;
export const MAX_PRO_CONTROL_PICTURE_BYTES = 128 * 1024 * 1024;

export type ProControlMessage =
  | { readonly type: "json"; readonly answer: ProAnswer }
  | { readonly type: "picture"; readonly data: Uint8Array };

/** Encodes one JSON command for the control socket. */
export function encodeProCommand(command: ProCommand): Buffer {
  const payload = Buffer.from(JSON.stringify(command), "utf8");
  if (payload.length === 0 || payload.length > MAX_PRO_CONTROL_JSON_BYTES) {
    throw new Error("The camera command is too large.");
  }
  const frame = Buffer.allocUnsafe(5 + payload.length);
  frame[0] = PRO_CONTROL_JSON;
  frame.writeInt32BE(payload.length, 1);
  payload.copy(frame, 5);
  return frame;
}

/** Incrementally parses JSON answers and pictures from the control socket. */
export class ProControlParser {
  private buffered = Buffer.alloc(0);

  feed(chunk: Uint8Array): ProControlMessage[] {
    if (chunk.length > 0) this.buffered = Buffer.concat([this.buffered, Buffer.from(chunk)]);
    const messages: ProControlMessage[] = [];
    while (this.buffered.length >= 5) {
      const type = this.buffered[0];
      if (type !== PRO_CONTROL_JSON && type !== PRO_CONTROL_PICTURE) {
        this.buffered = Buffer.alloc(0);
        throw new Error("The camera program sent an unknown control message.");
      }
      const length = this.buffered.readInt32BE(1);
      const limit = type === PRO_CONTROL_JSON ? MAX_PRO_CONTROL_JSON_BYTES : MAX_PRO_CONTROL_PICTURE_BYTES;
      if (length <= 0 || length > limit) {
        this.buffered = Buffer.alloc(0);
        throw new Error("The camera program sent an invalid control message length.");
      }
      if (this.buffered.length < 5 + length) break;
      const payload = this.buffered.subarray(5, 5 + length);
      this.buffered = this.buffered.subarray(5 + length);
      if (type === PRO_CONTROL_PICTURE) {
        messages.push({ type: "picture", data: Uint8Array.from(payload) });
        continue;
      }
      let raw: unknown;
      try {
        raw = JSON.parse(payload.toString("utf8"));
      } catch {
        throw new Error("The camera program sent an invalid JSON line.");
      }
      const parsed = proAnswerSchema.safeParse(raw);
      if (!parsed.success) {
        throw new Error("The camera program sent a line Ghosthands does not understand.");
      }
      messages.push({ type: "json", answer: parsed.data });
    }
    return messages;
  }
}
