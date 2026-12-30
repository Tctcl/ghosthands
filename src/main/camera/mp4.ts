/** A small fragmented MP4 muxer: H.264 as it comes from the phone and optional raw PCM sound. */

import type { PictureTurn } from "../../shared/pro-camera.js";

function u8(...values: number[]): Uint8Array {
  return Uint8Array.from(values.map((value) => value & 0xff));
}

function u16(value: number): Uint8Array {
  const out = new Uint8Array(2);
  new DataView(out.buffer).setUint16(0, value & 0xffff, false);
  return out;
}

function u32(value: number): Uint8Array {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, value >>> 0, false);
  return out;
}

function i32(value: number): Uint8Array {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setInt32(0, value, false);
  return out;
}

function u64(value: number | bigint): Uint8Array {
  const out = new Uint8Array(8);
  new DataView(out.buffer).setBigUint64(0, BigInt(value), false);
  return out;
}

function fixed16(value: number): Uint8Array {
  return u32(Math.round(value * 65536));
}

function text(value: string): Uint8Array {
  return Buffer.from(value, "utf8");
}

function concat(...parts: readonly Uint8Array[]): Uint8Array {
  const length = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function box(type: string, ...payload: readonly Uint8Array[]): Uint8Array {
  const body = concat(...payload);
  const out = new Uint8Array(8 + body.length);
  new DataView(out.buffer).setUint32(0, out.length, false);
  out.set(text(type), 4);
  out.set(body, 8);
  return out;
}

function fullBox(type: string, version: number, flags: number, ...payload: readonly Uint8Array[]): Uint8Array {
  return box(type, u8(version, (flags >>> 16) & 0xff, (flags >>> 8) & 0xff, flags & 0xff), ...payload);
}

const IDENTITY_MATRIX = [0x0001_0000, 0, 0, 0, 0x0001_0000, 0, 0, 0, 0x4000_0000] as const;
const IDENTITY_MATRIX_BYTES = concat(...IDENTITY_MATRIX.map(u32));

/** The tkhd matrix that turns the coded picture clockwise into an upright picture of the same box size. */
export function trackMatrix(turn: PictureTurn, width: number, height: number): Uint8Array {
  const one = 0x0001_0000;
  const negativeOne = 0xffff_0000;
  const widthFixed = width * one;
  const heightFixed = height * one;
  const values =
    turn === 90
      ? [0, one, 0, negativeOne, 0, 0, heightFixed, 0, 0x4000_0000]
      : turn === 180
        ? [negativeOne, 0, 0, 0, negativeOne, 0, widthFixed, heightFixed, 0x4000_0000]
        : turn === 270
          ? [0, negativeOne, 0, one, 0, 0, 0, widthFixed, 0x4000_0000]
          : IDENTITY_MATRIX;
  return concat(...values.map(u32));
}

export interface AnnexBSets {
  readonly sps: readonly Uint8Array[];
  readonly pps: readonly Uint8Array[];
  readonly others: readonly Uint8Array[];
}

/** Splits an Annex-B H.264 access unit into NAL units without their start codes. */
export function splitAnnexB(data: Uint8Array): Uint8Array[] {
  const nalus: Uint8Array[] = [];
  const findStart = (from: number): { readonly index: number; readonly length: number } | undefined => {
    for (let i = from; i + 2 < data.length; i++) {
      if (data[i] !== 0 || data[i + 1] !== 0) continue;
      if (data[i + 2] === 1) return { index: i, length: 3 };
      if (i + 3 < data.length && data[i + 2] === 0 && data[i + 3] === 1) return { index: i, length: 4 };
    }
    return undefined;
  };
  let current = findStart(0);
  while (current !== undefined) {
    const start = current.index + current.length;
    const next = findStart(start);
    const end = next === undefined ? data.length : next.index;
    if (end > start) nalus.push(data.subarray(start, end));
    current = next;
  }
  return nalus;
}

export function extractParameterSets(data: Uint8Array): AnnexBSets {
  const sps: Uint8Array[] = [];
  const pps: Uint8Array[] = [];
  const others: Uint8Array[] = [];
  for (const nalu of splitAnnexB(data)) {
    const type = (nalu[0] ?? 0) & 0x1f;
    if (type === 7) sps.push(Uint8Array.from(nalu));
    else if (type === 8) pps.push(Uint8Array.from(nalu));
    else others.push(nalu);
  }
  return { sps, pps, others };
}

export function hasParameterSets(data: Uint8Array): boolean {
  const sets = extractParameterSets(data);
  return sets.sps.length > 0 && sets.pps.length > 0;
}

export function buildAvcC(sps: readonly Uint8Array[], pps: readonly Uint8Array[]): Uint8Array {
  const first = sps[0];
  if (first === undefined || first.length < 4) throw new Error("The H.264 stream has no SPS.");
  if (pps.length === 0) throw new Error("The H.264 stream has no PPS.");
  const parts: Uint8Array[] = [
    u8(1, first[1] ?? 0x64, first[2] ?? 0, first[3] ?? 0x1f),
    u8(0xff),
    u8(0xe0 | Math.min(31, sps.length)),
    ...sps.map((spsNalu) => concat(u16(spsNalu.length), spsNalu)),
    u8(Math.min(255, pps.length)),
    ...pps.map((ppsNalu) => concat(u16(ppsNalu.length), ppsNalu)),
  ];
  return box("avcC", concat(...parts));
}

function avccSample(nalus: readonly Uint8Array[]): Uint8Array {
  return concat(...nalus.map((nalu) => concat(u32(nalu.length), nalu)));
}

export interface Mp4AudioConfig {
  readonly sampleRate: number;
  readonly channels: number;
}

export interface Mp4MuxerConfig {
  readonly width: number;
  readonly height: number;
  readonly sps: readonly Uint8Array[];
  readonly pps: readonly Uint8Array[];
  readonly audio?: Mp4AudioConfig | undefined;
  /** Clockwise turn of the coded picture for display. */
  readonly turn?: PictureTurn | undefined;
}

export interface Mp4VideoSample {
  readonly data: Uint8Array;
  readonly key: boolean;
  readonly ptsUs: number;
  readonly durationUs: number;
}

const VIDEO_TIMESCALE = 90_000;
const KEY_SAMPLE_FLAGS = 0x0200_0000;
const PLAIN_SAMPLE_FLAGS = 0x0101_0000;

/** Writes an ftyp and moov, then one moof+mdat per sample, so a crash leaves a playable file. */
export class FragmentedMp4Muxer {
  private sequence = 1;
  private readonly videoTrack = 1;
  private readonly audioTrack = 2;

  constructor(private readonly config: Mp4MuxerConfig) {
    if (config.width <= 0 || config.height <= 0) throw new Error("The video size must be positive.");
  }

  initSegment(): Uint8Array {
    const ftyp = box("ftyp", text("iso5"), u32(0), text("iso5"), text("iso6"), text("mp41"));
    const tracks = [this.videoTrak()];
    const trex = [this.trex(this.videoTrack)];
    if (this.config.audio !== undefined) {
      tracks.push(this.audioTrak(this.config.audio));
      trex.push(this.trex(this.audioTrack));
    }
    const mvhd = fullBox(
      "mvhd",
      0,
      0,
      u32(0),
      u32(0),
      u32(1000),
      u32(0),
      u32(0x0001_0000),
      u16(0x0100),
      u16(0),
      u32(0),
      u32(0),
      IDENTITY_MATRIX_BYTES,
      new Uint8Array(24),
      u32(tracks.length + 1),
    );
    const moov = box("moov", mvhd, ...tracks, box("mvex", ...trex));
    return concat(ftyp, moov);
  }

  videoFragment(sample: Mp4VideoSample): Uint8Array | undefined {
    const sets = extractParameterSets(sample.data);
    if (sets.others.length === 0) return undefined;
    const payload = avccSample(sets.others);
    const pts = Math.max(0, Math.round((sample.ptsUs * VIDEO_TIMESCALE) / 1_000_000));
    const duration = Math.max(1, Math.round((sample.durationUs * VIDEO_TIMESCALE) / 1_000_000));
    return this.fragment(
      this.videoTrack,
      pts,
      [{ duration, size: payload.length, flags: sample.key ? KEY_SAMPLE_FLAGS : PLAIN_SAMPLE_FLAGS }],
      payload,
    );
  }

  /** One PCM chunk of 16-bit little-endian samples; startFrame and frames are in audio sample frames. */
  audioFragment(pcm: Uint8Array, startFrame: number, frames: number): Uint8Array {
    if (pcm.length === 0 || frames <= 0) throw new Error("An audio fragment needs sound.");
    return this.fragment(
      this.audioTrack,
      startFrame,
      [{ duration: frames, size: pcm.length, flags: KEY_SAMPLE_FLAGS }],
      pcm,
    );
  }

  private fragment(
    trackId: number,
    baseTime: number,
    samples: readonly { readonly duration: number; readonly size: number; readonly flags: number }[],
    payload: Uint8Array,
  ): Uint8Array {
    const sequence = this.sequence++;
    const build = (dataOffset: number): Uint8Array => {
      const trun = fullBox(
        "trun",
        0,
        0x000701,
        u32(samples.length),
        i32(dataOffset),
        ...samples.flatMap((sample) => [u32(sample.duration), u32(sample.size), u32(sample.flags)]),
      );
      const tfhd = fullBox("tfhd", 0, 0x020000, u32(trackId));
      const tfdt = fullBox("tfdt", 1, 0, u64(baseTime));
      const traf = box("traf", tfhd, tfdt, trun);
      const mfhd = fullBox("mfhd", 0, 0, u32(sequence));
      return box("moof", mfhd, traf);
    };
    const placeholder = build(0);
    const moof = build(placeholder.length + 8);
    return concat(moof, box("mdat", payload));
  }

  private videoTrak(): Uint8Array {
    const { width, height } = this.config;
    const tkhd = fullBox(
      "tkhd",
      0,
      0x000007,
      u32(0),
      u32(0),
      u32(this.videoTrack),
      u32(0),
      u32(0),
      u32(0),
      u32(0),
      u16(0),
      u16(0),
      u16(0),
      u16(0),
      trackMatrix(this.config.turn ?? 0, width, height),
      fixed16(width),
      fixed16(height),
    );
    const mdhd = fullBox("mdhd", 0, 0, u32(0), u32(0), u32(VIDEO_TIMESCALE), u32(0), u16(0x55c4), u16(0));
    const hdlr = fullBox("hdlr", 0, 0, u32(0), text("vide"), new Uint8Array(12), text("VideoHandler\0"));
    const vmhd = fullBox("vmhd", 0, 1, u16(0), u16(0), u16(0), u16(0));
    const stsd = fullBox(
      "stsd",
      0,
      0,
      u32(1),
      box(
        "avc1",
        new Uint8Array(6),
        u16(1),
        u16(0),
        u16(0),
        u32(0),
        u32(0),
        u32(0),
        u16(width),
        u16(height),
        u32(0x0048_0000),
        u32(0x0048_0000),
        u32(0),
        u16(1),
        new Uint8Array(32),
        u16(0x0018),
        u16(0xffff),
        buildAvcC(this.config.sps, this.config.pps),
      ),
    );
    return box(
      "trak",
      tkhd,
      box("mdia", mdhd, hdlr, box("minf", vmhd, this.dinf(), this.emptyStbl(stsd))),
    );
  }

  private audioTrak(audio: Mp4AudioConfig): Uint8Array {
    if (audio.channels <= 0 || audio.sampleRate <= 0) throw new Error("The audio format must be positive.");
    const tkhd = fullBox(
      "tkhd",
      0,
      0x000007,
      u32(0),
      u32(0),
      u32(this.audioTrack),
      u32(0),
      u32(0),
      u32(0),
      u32(0),
      u16(0),
      u16(0),
      u16(0x0100),
      u16(0),
      IDENTITY_MATRIX_BYTES,
      fixed16(0),
      fixed16(0),
    );
    const mdhd = fullBox("mdhd", 0, 0, u32(0), u32(0), u32(audio.sampleRate), u32(0), u16(0x55c4), u16(0));
    const hdlr = fullBox("hdlr", 0, 0, u32(0), text("soun"), new Uint8Array(12), text("SoundHandler\0"));
    const smhd = fullBox("smhd", 0, 0, u16(0), u16(0));
    const pcmc = box("pcmC", u32(0), u8(1, 16));
    const stsd = fullBox(
      "stsd",
      0,
      0,
      u32(1),
      box(
        "ipcm",
        new Uint8Array(6),
        u16(1),
        u16(0),
        u16(0),
        u32(0),
        u16(audio.channels),
        u16(16),
        u16(0),
        u16(0),
        u32(audio.sampleRate * 65_536),
        pcmc,
      ),
    );
    return box(
      "trak",
      tkhd,
      box("mdia", mdhd, hdlr, box("minf", smhd, this.dinf(), this.emptyStbl(stsd))),
    );
  }

  private dinf(): Uint8Array {
    return box("dinf", fullBox("dref", 0, 0, u32(1), fullBox("url ", 0, 1)));
  }

  private emptyStbl(stsd: Uint8Array): Uint8Array {
    return box(
      "stbl",
      stsd,
      fullBox("stts", 0, 0, u32(0)),
      fullBox("stsc", 0, 0, u32(0)),
      fullBox("stsz", 0, 0, u32(0), u32(0)),
      fullBox("stco", 0, 0, u32(0)),
    );
  }

  private trex(trackId: number): Uint8Array {
    return fullBox("trex", 0, 0, u32(trackId), u32(1), u32(0), u32(0), u32(0));
  }
}
