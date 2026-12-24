import { describe, expect, it } from "vitest";
import {
  AUDIO_CHANNELS,
  AUDIO_SAMPLE_RATE,
  AudioStreamParser,
  CODEC_OPUS,
  CODEC_RAW,
  RAW_AUDIO_BYTES_PER_SECOND,
  isRawAudioCodec,
  type AudioStreamEvent,
} from "./audio.js";

function u32(n: number): number[] {
  return [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
}

function u64(n: bigint): number[] {
  const out: number[] = [];
  for (let shift = 56n; shift >= 0n; shift -= 8n) out.push(Number((n >> shift) & 0xffn));
  return out;
}

function deviceName(name: string): number[] {
  const out: number[] = Array.from({ length: 64 }, () => 0);
  [...new TextEncoder().encode(name)].forEach((b, i) => (out[i] = b));
  return out;
}

const codec = u32(CODEC_RAW);
const config = [...u64(1n << 62n), ...u32(4), 0x10, 0x20, 0x30, 0x40];
const pcm1 = [...u64(21_333n), ...u32(8), 1, 0, 2, 0, 3, 0, 4, 0];
const pcm2 = [...u64(42_666n), ...u32(4), 5, 0, 6, 0];
const stream = new Uint8Array([...codec, ...config, ...pcm1, ...pcm2]);

const expected: AudioStreamEvent[] = [
  { type: "codec", codecId: CODEC_RAW },
  { type: "packet", config: true, pts: 0, data: new Uint8Array([0x10, 0x20, 0x30, 0x40]) },
  { type: "packet", config: false, pts: 21_333, data: new Uint8Array([1, 0, 2, 0, 3, 0, 4, 0]) },
  { type: "packet", config: false, pts: 42_666, data: new Uint8Array([5, 0, 6, 0]) },
];

describe("AudioStreamParser", () => {
  it("parses a whole audio stream given at once", () => {
    const parser = new AudioStreamParser();
    expect(parser.feed(stream)).toEqual(expected);
  });

  it("parses the same stream given one byte at a time", () => {
    const parser = new AudioStreamParser();
    const events: AudioStreamEvent[] = [];
    for (const byte of stream) events.push(...parser.feed(new Uint8Array([byte])));
    expect(events).toEqual(expected);
  });

  it("skips the dummy byte and device name when audio is the first socket", () => {
    const parser = new AudioStreamParser({ dummyByte: true, deviceMeta: true });
    const handshake = [0, ...deviceName("Pixel 8"), ...codec];
    expect(parser.feed(new Uint8Array(handshake))).toEqual([
      { type: "deviceName", name: "Pixel 8" },
      { type: "codec", codecId: CODEC_RAW },
    ]);
  });

  it("reports a disabled audio stream and a configuration error", () => {
    const disabled = new AudioStreamParser();
    expect(disabled.feed(new Uint8Array(u32(0)))).toEqual([{ type: "disabled", error: false }]);
    const failed = new AudioStreamParser();
    expect(failed.feed(new Uint8Array(u32(1)))).toEqual([{ type: "disabled", error: true }]);
  });

  it("recognises raw and opus codec ids", () => {
    expect(isRawAudioCodec(CODEC_RAW)).toBe(true);
    // The bytes a phone running scrcpy-server really sends.
    expect(isRawAudioCodec(new DataView(new Uint8Array([0, 0x72, 0x61, 0x77]).buffer).getUint32(0))).toBe(true);
    expect(isRawAudioCodec(CODEC_OPUS)).toBe(false);
    expect(new AudioStreamParser().feed(new Uint8Array(u32(CODEC_OPUS)))).toEqual([
      { type: "codec", codecId: CODEC_OPUS },
    ]);
  });

  it("matches the raw 48 kHz s16 stereo PCM format", () => {
    expect(AUDIO_SAMPLE_RATE).toBe(48_000);
    expect(AUDIO_CHANNELS).toBe(2);
    expect(RAW_AUDIO_BYTES_PER_SECOND).toBe(192_000);
  });
});
