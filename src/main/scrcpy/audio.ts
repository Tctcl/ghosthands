/**
 * Parser for scrcpy-server's audio socket (protocol of scrcpy 5.1).
 *
 * The audio socket follows the video socket when video is enabled, so it has no dummy byte
 * and no device name. It begins with a 4-byte codec id (0 disabled, 1 error). After that
 * are 12-byte packet headers, like video frames: u64 pts and flags (bit 62 config) and a
 * u32 payload size, followed by `size` bytes.
 *
 * Ghosthands asks the server for `audio_codec=raw`: signed 16-bit little-endian stereo PCM
 * at 48 kHz. Each payload is a chunk of that PCM.
 */

export const CODEC_RAW = 0x00726177; // "raw", as scrcpy's AudioCodec.RAW sends it
export const CODEC_OPUS = 0x6f707573; // "opus"

export const AUDIO_SAMPLE_RATE = 48_000;
export const AUDIO_CHANNELS = 2;
export const AUDIO_BYTES_PER_SAMPLE = 2;
export const AUDIO_PCM_FORMAT = "s16le" as const;

const DEVICE_NAME_LENGTH = 64;
const HEADER_LENGTH = 12;
const FLAG_CONFIG = 1n << 62n;
const PTS_MASK = (1n << 61n) - 1n;

export type AudioStreamEvent =
  | { readonly type: "deviceName"; readonly name: string }
  | { readonly type: "codec"; readonly codecId: number }
  | { readonly type: "disabled"; readonly error: boolean }
  | {
      readonly type: "packet";
      readonly config: boolean;
      /** Presentation time in microseconds; 0 for config packets. */
      readonly pts: number;
      readonly data: Uint8Array;
    };

type State = "dummy" | "name" | "codec" | "header" | "payload" | "done";

export interface AudioParserOptions {
  /** True when the audio socket is the first socket and carries the dummy byte. */
  readonly dummyByte?: boolean;
  /** True when the socket starts with the 64-byte device name. */
  readonly deviceMeta?: boolean;
}

export class AudioStreamParser {
  private buffer: Uint8Array = new Uint8Array(0);
  private state: State;
  private readonly deviceMeta: boolean;
  private pending: { config: boolean; pts: number; size: number } | undefined;

  constructor(options: AudioParserOptions = {}) {
    this.deviceMeta = options.deviceMeta ?? false;
    this.state = (options.dummyByte ?? false) ? "dummy" : this.deviceMeta ? "name" : "codec";
  }

  /** Feed bytes as they arrive; returns every event completed by them. */
  feed(chunk: Uint8Array): AudioStreamEvent[] {
    this.append(chunk);
    const events: AudioStreamEvent[] = [];
    for (;;) {
      const event = this.step();
      if (event === "need-more") return events;
      if (event !== undefined) events.push(event);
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

  private step(): AudioStreamEvent | undefined | "need-more" {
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
        const ptsAndFlags = new DataView(header.buffer, header.byteOffset, 8).getBigUint64(0);
        const config = (ptsAndFlags & FLAG_CONFIG) !== 0n;
        this.pending = {
          config,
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
        return { type: "packet", config: pending.config, pts: pending.pts, data };
      }
      case "done":
        return "need-more";
    }
  }
}

/** Bytes per second of raw stereo s16 PCM at 48 kHz. */
export const RAW_AUDIO_BYTES_PER_SECOND = AUDIO_SAMPLE_RATE * AUDIO_CHANNELS * AUDIO_BYTES_PER_SAMPLE;

/** True when a codec id is the raw PCM codec Ghosthands asks for. */
export function isRawAudioCodec(codecId: number): boolean {
  return codecId === CODEC_RAW;
}

function readU32(bytes: Uint8Array, offset: number): number {
  return new DataView(bytes.buffer, bytes.byteOffset + offset, 4).getUint32(0);
}
