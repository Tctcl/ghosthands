import { describe, expect, it } from "vitest";
import {
  AVC_BUFFER_FLAG_CODEC_CONFIG,
  AVC_BUFFER_FLAG_KEY_FRAME,
  DualCameraWireParser,
} from "./dual-camera-wire.js";

function packet(flags: number, pts: bigint, payload: number[]): Buffer {
  const header = Buffer.alloc(16);
  header.writeInt32BE(flags, 0);
  header.writeBigInt64BE(pts, 4);
  header.writeInt32BE(payload.length, 12);
  return Buffer.concat([header, Buffer.from(payload)]);
}

describe("DualCameraWireParser", () => {
  it("parses split headers and payloads and marks codec configuration as a key chunk", () => {
    const parser = new DualCameraWireParser("front", 1280, 720);
    const encoded = packet(AVC_BUFFER_FLAG_CODEC_CONFIG, 0n, [0, 0, 0, 1, 103]);
    expect(parser.feed(encoded.subarray(0, 8))).toEqual([]);
    expect(parser.feed(encoded.subarray(8))).toEqual([
      {
        type: "config",
        facing: "front",
        key: true,
        pts: 0,
        data: Uint8Array.from([0, 0, 0, 1, 103]),
        width: 1280,
        height: 720,
      },
    ]);
  });

  it("parses several packets and preserves keyframe flags and timestamps", () => {
    const parser = new DualCameraWireParser("back", 640, 480);
    const events = parser.feed(Buffer.concat([
      packet(AVC_BUFFER_FLAG_KEY_FRAME, 50_000n, [1, 2]),
      packet(0, 83_333n, [3]),
    ]));
    expect(events.map(({ type, key, pts, data }) => ({ type, key, pts, data: [...data] }))).toEqual([
      { type: "frame", key: true, pts: 50_000, data: [1, 2] },
      { type: "frame", key: false, pts: 83_333, data: [3] },
    ]);
  });

  it("rejects malformed packet lengths and timestamps", () => {
    const parser = new DualCameraWireParser("back", 1280, 720);
    const malformed = Buffer.alloc(16);
    malformed.writeInt32BE(-1, 12);
    expect(() => parser.feed(malformed)).toThrow(/invalid dual-camera packet length/);
    const badTimestamp = packet(0, -1n, [1]);
    expect(() => parser.feed(badTimestamp)).toThrow(/invalid dual-camera timestamp/);
  });
});
