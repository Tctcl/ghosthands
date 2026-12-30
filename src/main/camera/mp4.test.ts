import { describe, expect, it } from "vitest";
import { buildAvcC, extractParameterSets, FragmentedMp4Muxer, splitAnnexB, trackMatrix } from "./mp4.js";

const SPS = Uint8Array.from([0, 0, 0, 1, 0x67, 0x64, 0x00, 0x28, 0xac]);
const PPS = Uint8Array.from([0, 0, 0, 1, 0x68, 0xee, 0x3c, 0x80]);
const IDR = Uint8Array.from([0, 0, 0, 1, 0x65, 0x88, 0x84, 0x21]);
const PFRAME = Uint8Array.from([0, 0, 1, 0x41, 0x9a, 0x22]);

interface TopBox {
  readonly type: string;
  readonly start: number;
  readonly size: number;
  readonly payload: Uint8Array;
}

function topBoxes(data: Uint8Array): TopBox[] {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const boxes: TopBox[] = [];
  let offset = 0;
  while (offset + 8 <= data.length) {
    const size = view.getUint32(offset, false);
    const type = Buffer.from(data.subarray(offset + 4, offset + 8)).toString("ascii");
    expect(size).toBeGreaterThanOrEqual(8);
    expect(offset + size).toBeLessThanOrEqual(data.length);
    boxes.push({ type, start: offset, size, payload: data.subarray(offset + 8, offset + size) });
    offset += size;
  }
  expect(offset).toBe(data.length);
  return boxes;
}

function boxTypes(data: Uint8Array): string[] {
  return topBoxes(data).map((box) => box.type);
}

function contains(data: Uint8Array, needle: string): boolean {
  return Buffer.from(data).includes(Buffer.from(needle, "ascii"));
}

function matrixValues(turn: 0 | 90 | 180 | 270, width: number, height: number): number[] {
  const bytes = trackMatrix(turn, width, height);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return Array.from({ length: 9 }, (_, index) => view.getInt32(index * 4, false));
}

describe("fragmented MP4 muxer", () => {
  it("writes the clockwise turn into the track header matrix with matching translation", () => {
    const one = 0x0001_0000;
    expect(matrixValues(0, 1920, 1080)).toEqual([one, 0, 0, 0, one, 0, 0, 0, 0x4000_0000]);
    expect(matrixValues(90, 1920, 1080)).toEqual([0, one, 0, -one, 0, 0, 1080 * one, 0, 0x4000_0000]);
    expect(matrixValues(180, 1920, 1080)).toEqual([-one, 0, 0, 0, -one, 0, 1920 * one, 1080 * one, 0x4000_0000]);
    expect(matrixValues(270, 1920, 1080)).toEqual([0, -one, 0, one, 0, 0, 0, 1920 * one, 0x4000_0000]);
  });

  it("writes the turn into a video track while keeping the coded size", () => {
    const muxer = new FragmentedMp4Muxer({ width: 640, height: 480, turn: 90, sps: [SPS.subarray(4)], pps: [PPS.subarray(4)] });
    const init = muxer.initSegment();
    const text = Buffer.from(init);
    const typeAt = text.indexOf("tkhd");
    expect(typeAt).toBeGreaterThan(0);
    const view = new DataView(init.buffer, init.byteOffset, init.byteLength);
    const matrixAt = typeAt + 4 + 4 + 20 + 8 + 8;
    const matrix = Array.from({ length: 9 }, (_, index) => view.getInt32(matrixAt + index * 4, false));
    expect(matrix).toEqual(matrixValues(90, 640, 480));
    expect(view.getUint32(matrixAt + 36, false)).toBe(640 * 0x0001_0000);
    expect(view.getUint32(matrixAt + 40, false)).toBe(480 * 0x0001_0000);
  });

  it("splits Annex-B NAL units and finds SPS and PPS", () => {
    const sets = extractParameterSets(Buffer.concat([Buffer.from(SPS), Buffer.from(PPS), Buffer.from(IDR)]));
    expect(sets.sps).toHaveLength(1);
    expect(sets.pps).toHaveLength(1);
    expect(sets.others).toHaveLength(1);
    expect(splitAnnexB(PFRAME)[0]).toEqual(Uint8Array.from([0x41, 0x9a, 0x22]));
    expect([...buildAvcC(sets.sps, sets.pps).subarray(0, 12)]).toEqual([0, 0, 0, 28, 0x61, 0x76, 0x63, 0x43, 1, 0x64, 0, 0x28]);
  });

  it("writes ftyp, moov with avcC and optional PCM sound, then playable fragments", () => {
    const videoOnly = new FragmentedMp4Muxer({ width: 1280, height: 720, sps: [SPS.subarray(4)], pps: [PPS.subarray(4)] });
    expect(boxTypes(videoOnly.initSegment())).toEqual(["ftyp", "moov"]);
    expect(contains(videoOnly.initSegment(), "avcC")).toBe(true);
    expect(contains(videoOnly.initSegment(), "ipcm")).toBe(false);

    const muxer = new FragmentedMp4Muxer({
      width: 1920,
      height: 1080,
      sps: [SPS.subarray(4)],
      pps: [PPS.subarray(4)],
      audio: { sampleRate: 48_000, channels: 2 },
    });
    const init = muxer.initSegment();
    expect(boxTypes(init)).toEqual(["ftyp", "moov"]);
    expect(contains(init, "avcC")).toBe(true);
    expect(contains(init, "ipcm")).toBe(true);
    expect(contains(init, "pcmC")).toBe(true);

    const frame = muxer.videoFragment({
      data: Buffer.concat([Buffer.from(SPS), Buffer.from(PPS), Buffer.from(IDR)]),
      key: true,
      ptsUs: 1_000_000,
      durationUs: 33_333,
    });
    expect(frame).toBeDefined();
    const boxes = topBoxes(frame ?? new Uint8Array());
    expect(boxes.map((box) => box.type)).toEqual(["moof", "mdat"]);
    const moof = boxes[0];
    const mdat = boxes[1];
    expect(moof).toBeDefined();
    expect(mdat).toBeDefined();
    const mdatPayload = mdat?.payload ?? new Uint8Array();
    // The sample is one length-prefixed IDR NAL unit, without SPS and PPS.
    expect(new DataView(mdatPayload.buffer, mdatPayload.byteOffset, 4).getUint32(0, false)).toBe(4);
    expect([...mdatPayload.subarray(4)]).toEqual([0x65, 0x88, 0x84, 0x21]);
    // trun data offset points at the mdat payload.
    const moofPayload = moof?.payload ?? new Uint8Array();
    const offsetAt = Buffer.from(moofPayload).indexOf(Buffer.from("trun", "ascii"));
    expect(offsetAt).toBeGreaterThan(0);
    const dataOffset = new DataView(moofPayload.buffer, moofPayload.byteOffset, moofPayload.byteLength).getInt32(
      offsetAt + 4 + 4 + 4,
      false,
    );
    expect(dataOffset).toBe((moof?.size ?? 0) + 8);

    const audio = muxer.audioFragment(Uint8Array.from([1, 0, 2, 0, 3, 0, 4, 0]), 0, 2);
    expect(topBoxes(audio).map((box) => box.type)).toEqual(["moof", "mdat"]);
    expect(muxer.videoFragment({ data: PFRAME, key: false, ptsUs: 0, durationUs: 33_333 })).toBeDefined();
  });

  it("leaves a complete file when the process dies after any fragment", () => {
    const muxer = new FragmentedMp4Muxer({ width: 640, height: 480, sps: [SPS.subarray(4)], pps: [PPS.subarray(4)] });
    const parts: Uint8Array[] = [muxer.initSegment()];
    parts.push(muxer.videoFragment({ data: IDR, key: true, ptsUs: 0, durationUs: 33_333 }) ?? new Uint8Array());
    parts.push(muxer.videoFragment({ data: PFRAME, key: false, ptsUs: 33_333, durationUs: 33_333 }) ?? new Uint8Array());
    const file = Buffer.concat(parts);
    expect(boxTypes(file)).toEqual(["ftyp", "moov", "moof", "mdat", "moof", "mdat"]);
  });
});
