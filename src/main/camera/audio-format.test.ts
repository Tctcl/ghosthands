import { describe, expect, it } from "vitest";
import { DEFAULT_CAMERA_SETTINGS, type CameraSettings } from "../../shared/camera.js";
import { PcmStreamConverter, SCRCPY_AUDIO_LAYOUT, audioFormatFor } from "./audio-format.js";

const SETTINGS: Pick<CameraSettings, "audioSampleRate" | "audioChannels" | "audioBufferMs"> = {
  audioSampleRate: DEFAULT_CAMERA_SETTINGS.audioSampleRate,
  audioChannels: DEFAULT_CAMERA_SETTINGS.audioChannels,
  audioBufferMs: DEFAULT_CAMERA_SETTINGS.audioBufferMs,
};

function pcm(values: readonly number[]): Uint8Array {
  const bytes = new Uint8Array(values.length * 2);
  const view = new DataView(bytes.buffer);
  values.forEach((sample, index) => view.setInt16(index * 2, sample, true));
  return bytes;
}

function samples(bytes: Uint8Array): number[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out: number[] = [];
  for (let offset = 0; offset + 1 < bytes.byteLength; offset += 2) out.push(view.getInt16(offset, true));
  return out;
}

describe("audioFormatFor", () => {
  it("builds the sink format from the selected options and device name", () => {
    expect(
      audioFormatFor(
        { audioSampleRate: 44_100, audioChannels: 1, audioBufferMs: 160 },
        "Ghosthands Microphone (Pixel 7 Pro)",
      ),
    ).toEqual({
      sampleRate: 44_100,
      channels: 1,
      encoding: "s16le",
      bufferMs: 160,
      name: "Ghosthands Microphone (Pixel 7 Pro)",
    });
    expect(audioFormatFor(SETTINGS)).toEqual({ sampleRate: 48_000, channels: 2, encoding: "s16le", bufferMs: 80 });
  });
});

describe("PcmStreamConverter", () => {
  it("returns the packet unchanged when the format is already 48 kHz stereo", () => {
    const converter = new PcmStreamConverter(SCRCPY_AUDIO_LAYOUT, { sampleRate: 48_000, channels: 2 });
    const input = pcm([1, 2, 3, 4]);
    expect(converter.push(input)).toBe(input);
  });

  it("downmixes stereo to mono by averaging left and right", () => {
    const converter = new PcmStreamConverter(SCRCPY_AUDIO_LAYOUT, { sampleRate: 48_000, channels: 1 });
    const output = converter.push(pcm([100, 300, -200, 200, 0, 1]));
    expect(samples(output)).toEqual([200, 0, 1]);
  });

  it("halves the sample rate by keeping every second frame", () => {
    const converter = new PcmStreamConverter(SCRCPY_AUDIO_LAYOUT, { sampleRate: 24_000, channels: 2 });
    const output = converter.push(pcm([0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5]));
    expect(samples(output)).toEqual([0, 0, 2, 2, 4, 4]);
  });

  it("keeps phase and continuity across uneven chunks at 44.1 kHz", () => {
    const frames: number[] = [];
    for (let i = 0; i < 200; i++) frames.push(i * 10, -i * 10);
    const input = pcm(frames);
    const single = new PcmStreamConverter(SCRCPY_AUDIO_LAYOUT, { sampleRate: 44_100, channels: 2 });
    const expected = samples(single.push(input));
    const split = new PcmStreamConverter(SCRCPY_AUDIO_LAYOUT, { sampleRate: 44_100, channels: 2 });
    const first = input.subarray(0, 37 * 4);
    const second = input.subarray(37 * 4);
    const actual = [...samples(split.push(first)), ...samples(split.push(second))];
    expect(actual).toEqual(expected);
    expect(expected.length).toBeGreaterThan(300);
    expect(expected.length).toBeLessThan(400);
  });

  it("duplicates mono input for stereo output", () => {
    const converter = new PcmStreamConverter({ sampleRate: 48_000, channels: 1 }, { sampleRate: 48_000, channels: 2 });
    expect(samples(converter.push(pcm([7, 8])))).toEqual([7, 7, 8, 8]);
  });

  it("ignores a trailing partial frame", () => {
    const converter = new PcmStreamConverter(SCRCPY_AUDIO_LAYOUT, { sampleRate: 48_000, channels: 1 });
    expect(samples(converter.push(new Uint8Array([10, 0, 20, 0, 30])))).toEqual([15]);
  });
});
