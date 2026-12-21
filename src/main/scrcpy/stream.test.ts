import { describe, expect, it } from "vitest";
import { CODEC_H264, VideoStreamParser, type StreamEvent } from "./stream.js";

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

const handshake = [0, ...deviceName("Pixel 8"), ...u32(CODEC_H264)];
const session = [...u32(0x8000_0000), ...u32(1080), ...u32(2400)];
const configPacket = [...u64(1n << 62n), ...u32(3), 0x67, 0x64, 0x00];
const keyFrame = [...u64((1n << 61n) | 33_333n), ...u32(2), 0xaa, 0xbb];
const deltaFrame = [...u64(66_666n), ...u32(1), 0xcc];
const stream = new Uint8Array([...handshake, ...session, ...configPacket, ...keyFrame, ...deltaFrame]);

const expected: StreamEvent[] = [
  { type: "deviceName", name: "Pixel 8" },
  { type: "codec", codecId: CODEC_H264 },
  { type: "session", width: 1080, height: 2400 },
  { type: "packet", config: true, keyFrame: false, pts: 0, data: new Uint8Array([0x67, 0x64, 0x00]) },
  { type: "packet", config: false, keyFrame: true, pts: 33_333, data: new Uint8Array([0xaa, 0xbb]) },
  { type: "packet", config: false, keyFrame: false, pts: 66_666, data: new Uint8Array([0xcc]) },
];

describe("VideoStreamParser", () => {
  it("parses a whole stream given at once", () => {
    const parser = new VideoStreamParser({ dummyByte: true, deviceMeta: true });
    expect(parser.feed(stream)).toEqual(expected);
  });

  it("parses the same stream given one byte at a time", () => {
    const parser = new VideoStreamParser({ dummyByte: true, deviceMeta: true });
    const events: StreamEvent[] = [];
    for (const byte of stream) events.push(...parser.feed(new Uint8Array([byte])));
    expect(events).toEqual(expected);
  });

  it("skips the dummy byte and device name when told they are absent", () => {
    const parser = new VideoStreamParser({ dummyByte: false, deviceMeta: false });
    expect(parser.feed(new Uint8Array([...u32(CODEC_H264), ...session]))).toEqual([
      { type: "codec", codecId: CODEC_H264 },
      { type: "session", width: 1080, height: 2400 },
    ]);
  });

  it("reports a disabled stream and a configuration error", () => {
    const disabled = new VideoStreamParser({ dummyByte: false, deviceMeta: false });
    expect(disabled.feed(new Uint8Array(u32(0)))).toEqual([{ type: "disabled", error: false }]);
    const failed = new VideoStreamParser({ dummyByte: false, deviceMeta: false });
    expect(failed.feed(new Uint8Array(u32(1)))).toEqual([{ type: "disabled", error: true }]);
  });

  it("reads a new session after a rotation", () => {
    const parser = new VideoStreamParser({ dummyByte: false, deviceMeta: false });
    parser.feed(new Uint8Array([...u32(CODEC_H264), ...session]));
    const rotated = [...u32(0x8000_0000), ...u32(2400), ...u32(1080)];
    expect(parser.feed(new Uint8Array(rotated))).toEqual([{ type: "session", width: 2400, height: 1080 }]);
  });
});
