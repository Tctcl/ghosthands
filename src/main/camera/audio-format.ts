import type { CameraSettings } from "../../shared/camera.js";
import { AUDIO_CHANNELS, AUDIO_SAMPLE_RATE } from "../scrcpy/audio.js";
import type { AudioFormat } from "./backend.js";

/** The raw PCM format scrcpy-server sends: 48 kHz, stereo, signed 16-bit little endian. */
export const SCRCPY_AUDIO_LAYOUT = { sampleRate: AUDIO_SAMPLE_RATE, channels: AUDIO_CHANNELS } as const;

/** Builds the audio sink format from the user's choices. */
export function audioFormatFor(
  settings: Pick<CameraSettings, "audioSampleRate" | "audioChannels" | "audioBufferMs">,
  name?: string,
): AudioFormat {
  const trimmed = name?.trim();
  return {
    sampleRate: settings.audioSampleRate,
    channels: settings.audioChannels,
    encoding: "s16le",
    bufferMs: settings.audioBufferMs,
    ...(trimmed === undefined || trimmed === "" ? {} : { name: trimmed }),
  };
}

export interface PcmLayout {
  readonly sampleRate: number;
  readonly channels: number;
}

/**
 * Converts the phone's raw 48 kHz stereo PCM to the selected sample rate and channel count.
 * Keeps the last input frame and the fractional phase between chunks, so streamed audio stays
 * continuous when scrcpy sends packets of uneven size.
 */
export class PcmStreamConverter {
  private readonly same: boolean;
  private previous: readonly number[] | undefined;
  private startIndex = 0;
  private nextPosition = 0;

  constructor(
    private readonly from: PcmLayout,
    private readonly to: PcmLayout,
  ) {
    this.same = from.sampleRate === to.sampleRate && from.channels === to.channels;
  }

  reset(): void {
    this.previous = undefined;
    this.startIndex = 0;
    this.nextPosition = 0;
  }

  push(pcm: Uint8Array): Uint8Array {
    if (this.same) return pcm;
    const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
    const inChannels = this.from.channels;
    const outChannels = this.to.channels;
    const frameBytes = inChannels * 2;
    const frameCount = Math.floor(pcm.byteLength / frameBytes);
    if (frameCount === 0) return new Uint8Array(0);

    const frames: number[][] = [];
    for (let i = 0; i < frameCount; i++) {
      const base = i * frameBytes;
      if (outChannels === 1) {
        let sum = 0;
        for (let channel = 0; channel < inChannels; channel++) {
          sum += view.getInt16(base + channel * 2, true);
        }
        frames.push([Math.round(sum / inChannels)]);
      } else {
        const frame: number[] = [];
        for (let channel = 0; channel < outChannels; channel++) {
          const sourceChannel = Math.min(channel, inChannels - 1);
          frame.push(view.getInt16(base + sourceChannel * 2, true));
        }
        frames.push(frame);
      }
    }
    return this.resample(frames, outChannels);
  }

  private resample(frames: readonly number[][], outChannels: number): Uint8Array {
    const baseIndex = this.previous === undefined ? this.startIndex : this.startIndex - 1;
    const source = this.previous === undefined ? frames : [this.previous, ...frames];
    const lastIndex = this.startIndex + frames.length - 1;
    const step = this.from.sampleRate / this.to.sampleRate;
    const samples: number[] = [];

    for (;;) {
      if (this.nextPosition > lastIndex) break;
      const floor = Math.floor(this.nextPosition);
      const fraction = this.nextPosition - floor;
      const index = floor - baseIndex;
      const first = source[index];
      if (first === undefined) break;
      let frame: readonly number[];
      if (fraction === 0) {
        frame = first;
      } else {
        const second = source[index + 1];
        if (second === undefined) break;
        frame = first.map((value, channel) => value + ((second[channel] ?? value) - value) * fraction);
      }
      for (let channel = 0; channel < outChannels; channel++) {
        const value = Math.round(frame[channel] ?? 0);
        samples.push(Math.max(-32768, Math.min(32767, value)));
      }
      this.nextPosition += step;
    }

    const last = frames[frames.length - 1];
    if (last !== undefined) this.previous = last;
    this.startIndex += frames.length;
    return encodePcm16(samples);
  }
}

function encodePcm16(samples: readonly number[]): Uint8Array {
  const out = new Uint8Array(samples.length * 2);
  const view = new DataView(out.buffer);
  for (let i = 0; i < samples.length; i++) {
    view.setInt16(i * 2, samples[i] ?? 0, true);
  }
  return out;
}
