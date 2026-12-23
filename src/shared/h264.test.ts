import { describe, expect, it } from "vitest";
import { avcDecoderConfiguration, avcSample } from "./h264.js";

const sps = Uint8Array.from([0x67, 0x42, 0xe0, 0x1f, 0x89, 0x8b]);
const pps = Uint8Array.from([0x68, 0xce, 0x3c, 0x80]);
const config = Uint8Array.from([0, 0, 0, 1, ...sps, 0, 0, 1, ...pps]);

describe("H.264 WebCodecs input", () => {
  it("builds an AVC decoder description from SPS and PPS NAL units", () => {
    expect([...avcDecoderConfiguration(config)]).toEqual([
      1, 0x42, 0xe0, 0x1f, 0xff, 0xe1, 0, sps.length,
      ...sps, 1, 0, pps.length, ...pps,
    ]);
  });

  it("converts three- and four-byte Annex-B start codes to length-prefixed samples", () => {
    const idr = Uint8Array.from([0x65, 1, 2]);
    const delta = Uint8Array.from([0x41, 3]);
    const sample = Uint8Array.from([0, 0, 0, 1, ...idr, 0, 0, 1, ...delta]);
    expect([...avcSample(sample)]).toEqual([
      0, 0, 0, idr.length, ...idr,
      0, 0, 0, delta.length, ...delta,
    ]);
  });

  it("rejects a codec configuration without both SPS and PPS", () => {
    expect(() => avcDecoderConfiguration(Uint8Array.from([0, 0, 1, ...sps]))).toThrow(
      "The phone sent an incomplete H.264 configuration.",
    );
  });

  it("rejects a frame without Annex-B NAL units", () => {
    expect(() => avcSample(Uint8Array.from([1, 2, 3]))).toThrow("The phone sent an empty H.264 frame.");
  });
});
