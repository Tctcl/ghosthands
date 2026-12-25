import { describe, expect, it } from "vitest";
import { CLIP_RATE, clipPeak, encodeClip, isSilent, louder, soundBytes } from "./sound.js";

const steady = (value: number): Buffer => {
  const pcm = Buffer.alloc(soundBytes(0.1));
  for (let at = 0; at < pcm.length; at += 2) pcm.writeInt16LE(value, at);
  return pcm;
};

describe("quiet sound of the phone", () => {
  it("is made louder, but not beyond what fits", () => {
    expect(clipPeak(louder(encodeClip([steady(300)])))).toBeCloseTo(0.5, 1);
    expect(clipPeak(louder(encodeClip([steady(20)])))).toBeCloseTo((20 * 64) / 32_767, 2);
    const loud = encodeClip([steady(-20_000)]);
    expect(louder(loud)).toBe(loud);
  });

  it("stays silence when nothing played", () => {
    expect(clipPeak(louder(encodeClip([steady(0)])))).toBe(0);
    expect(isSilent([])).toBe(true);
    expect(isSilent([steady(0), steady(3)])).toBe(true);
    expect(isSilent([steady(0), steady(40)])).toBe(false);
    const quiet = steady(256);
    expect(isSilent([quiet.subarray(0, 1), quiet.subarray(1)])).toBe(false);
  });
});

describe("encodeClip", () => {
  it("makes a 16 kHz mono WAV of the same length, whatever the chunk sizes", () => {
    const pcm = Buffer.alloc(soundBytes(0.5));
    for (let at = 0; at < pcm.length; at += 4) {
      pcm.writeInt16LE(1000, at);
      pcm.writeInt16LE(3000, at + 2);
    }
    const wav = Buffer.from(encodeClip([pcm.subarray(0, 1001), pcm.subarray(1001)]));
    expect(wav.toString("ascii", 0, 4)).toBe("RIFF");
    expect(wav.readUInt32LE(24)).toBe(CLIP_RATE);
    expect(wav.readUInt32LE(40)).toBe(CLIP_RATE);
    expect(wav.length).toBe(44 + CLIP_RATE);
    expect(wav.readInt16LE(44)).toBe(2000);
    expect(clipPeak(wav)).toBeCloseTo(2000 / 32_767);
  });

  it("reports silence as zero", () => {
    expect(clipPeak(encodeClip([new Uint8Array(soundBytes(0.1))]))).toBe(0);
  });
});
