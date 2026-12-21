import { describe, expect, it } from "vitest";
import { avcCodecString, VideoAssembler } from "./h264.js";

// SPS for High profile (100), constraints 0, level 4.0 (0x28), then a PPS.
const config = new Uint8Array([0, 0, 0, 1, 0x67, 0x64, 0x00, 0x28, 0xac, 0, 0, 0, 1, 0x68, 0xee, 0x3c, 0x80]);

describe("avcCodecString", () => {
  it("reads profile, constraints and level from the SPS", () => {
    expect(avcCodecString(config)).toBe("avc1.640028");
  });

  it("finds the SPS after a 3-byte start code too", () => {
    expect(avcCodecString(new Uint8Array([0, 0, 1, 0x67, 0x42, 0xc0, 0x1f]))).toBe("avc1.42c01f");
  });

  it("returns undefined without an SPS", () => {
    expect(avcCodecString(new Uint8Array([0, 0, 0, 1, 0x68, 0xee]))).toBeUndefined();
  });
});

describe("VideoAssembler", () => {
  it("emits a config with the session size and prepends SPS/PPS to the next frame only", () => {
    const assembler = new VideoAssembler();
    assembler.session(1080, 2400);
    expect(assembler.packet({ config: true, keyFrame: false, pts: 0, data: config })).toEqual([
      { type: "config", codec: "avc1.640028", width: 1080, height: 2400 },
    ]);
    const first = assembler.packet({ config: false, keyFrame: true, pts: 10, data: new Uint8Array([9, 9]) });
    expect(first).toEqual([{ type: "frame", key: true, pts: 10, data: new Uint8Array([...config, 9, 9]) }]);
    const second = assembler.packet({ config: false, keyFrame: false, pts: 20, data: new Uint8Array([7]) });
    expect(second).toEqual([{ type: "frame", key: false, pts: 20, data: new Uint8Array([7]) }]);
  });
});
