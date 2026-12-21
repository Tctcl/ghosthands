/**
 * Parser for scrcpy-server's video socket (protocol of scrcpy 5.1).
 *
 * Byte layout, in order:
 *   1 byte    dummy byte (forward tunnel only, first socket only)
 *   64 bytes  device name, UTF-8, NUL-padded (first socket only)
 *   4 bytes   codec id ("h264" = 0x68323634), or 0 (disabled) / 1 (error)
 *   then 12-byte headers, each either:
 *     session: u32 flags (bit 31 set, bit 0 = client resize), u32 width, u32 height (no payload)
 *     frame:   u64 pts and flags (bit 62 config, bit 61 key frame), u32 size, then `size` bytes
 */

export const CODEC_H264 = 0x68323634;
const DEVICE_NAME_LENGTH = 64;
const HEADER_LENGTH = 12;
const FLAG_CONFIG = 1n << 62n;
const FLAG_KEY_FRAME = 1n << 61n;
const PTS_MASK = (1n << 61n) - 1n;

export type StreamEvent =
  | { readonly type: "deviceName"; readonly name: string }
  | { readonly type: "codec"; readonly codecId: number }
  | { readonly type: "disabled"; readonly error: boolean }
  | { readonly type: "session"; readonly width: number; readonly height: number }
  | {
      readonly type: "packet";
      readonly config: boolean;
      readonly keyFrame: boolean;
      /** Presentation time in microseconds; 0 for config packets. */
      readonly pts: number;
      readonly data: Uint8Array;
    };

type State = "dummy" | "name" | "codec" | "header" | "payload" | "done";

export interface StreamParserOptions {
  /** True for the first socket of a forward-tunnel connection. */
  readonly dummyByte: boolean;
  /** True for the first socket when send_device_meta is on (the default). */
  readonly deviceMeta: boolean;
}

export class VideoStreamParser {
  private buffer: Uint8Array = new Uint8Array(0);
  private state: State;
  private readonly deviceMeta: boolean;
  private pending: { config: boolean; keyFrame: boolean; pts: number; size: number } | undefined;

  constructor(options: StreamParserOptions) {
    this.deviceMeta = options.deviceMeta;
    this.state = options.dummyByte ? "dummy" : options.deviceMeta ? "name" : "codec";
  }

  /** Feed bytes as they arrive; returns every event completed by them. */
  feed(chunk: Uint8Array): StreamEvent[] {
    this.append(chunk);
    const events: StreamEvent[] = [];
    for (;;) {
      const event = this.step();
      if (event === "need-more") {
        return events;
      }
      if (event !== undefined) {
        events.push(event);
      }
    }
  }

  private append(chunk: Uint8Array): void {
    if (this.buffer.length === 0) {
      this.buffer = chunk;
      return;
    }
    const merged = new Uint8Array(this.buffer.length + chunk.length);
    merged.set(this.buffer);
    merged.set(chunk, this.buffer.length);
    this.buffer = merged;
  }

  private take(length: number): Uint8Array {
    const out = this.buffer.subarray(0, length);
    this.buffer = this.buffer.subarray(length);
    return out;
  }

  private step(): StreamEvent | undefined | "need-more" {
    switch (this.state) {
      case "dummy": {
        if (this.buffer.length < 1) return "need-more";
        this.take(1);
        this.state = this.deviceMeta ? "name" : "codec";
        return undefined;
      }
      case "name": {
        if (this.buffer.length < DEVICE_NAME_LENGTH) return "need-more";
        const raw = this.take(DEVICE_NAME_LENGTH);
        const end = raw.indexOf(0);
        const name = new TextDecoder().decode(end === -1 ? raw : raw.subarray(0, end));
        this.state = "codec";
        return { type: "deviceName", name };
      }
      case "codec": {
        if (this.buffer.length < 4) return "need-more";
        const codecId = readU32(this.take(4), 0);
        if (codecId === 0 || codecId === 1) {
          this.state = "done";
          return { type: "disabled", error: codecId === 1 };
        }
        this.state = "header";
        return { type: "codec", codecId };
      }
      case "header": {
        if (this.buffer.length < HEADER_LENGTH) return "need-more";
        const header = this.take(HEADER_LENGTH);
        if (((header[0] ?? 0) & 0x80) !== 0) {
          return { type: "session", width: readU32(header, 4), height: readU32(header, 8) };
        }
        const ptsAndFlags = new DataView(header.buffer, header.byteOffset, 8).getBigUint64(0);
        const config = (ptsAndFlags & FLAG_CONFIG) !== 0n;
        this.pending = {
          config,
          keyFrame: (ptsAndFlags & FLAG_KEY_FRAME) !== 0n,
          pts: config ? 0 : Number(ptsAndFlags & PTS_MASK),
          size: readU32(header, 8),
        };
        this.state = "payload";
        return undefined;
      }
      case "payload": {
        const pending = this.pending;
        if (pending === undefined) {
          this.state = "header";
          return undefined;
        }
        if (this.buffer.length < pending.size) return "need-more";
        // Copy, so the event owns its bytes and the parser can drop the rest of the chunk.
        const data = this.take(pending.size).slice();
        this.pending = undefined;
        this.state = "header";
        return { type: "packet", config: pending.config, keyFrame: pending.keyFrame, pts: pending.pts, data };
      }
      case "done":
        return "need-more";
    }
  }
}

function readU32(bytes: Uint8Array, offset: number): number {
  return new DataView(bytes.buffer, bytes.byteOffset + offset, 4).getUint32(0);
}
