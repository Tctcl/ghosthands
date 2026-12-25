/** Raw phone sound: 48 kHz, signed 16-bit, stereo. */
const INPUT_RATE = 48_000;
const INPUT_FRAME_BYTES = 4;
/** What agents get: 16 kHz mono, which is enough for speech and a sixth of the size. */
export const CLIP_RATE = 16_000;
const FRAMES_PER_SAMPLE = INPUT_RATE / CLIP_RATE;

/** Bytes of raw phone sound for a number of seconds. */
export function soundBytes(seconds: number): number {
  return Math.round(seconds * INPUT_RATE) * INPUT_FRAME_BYTES;
}

/** A WAV file, 16 kHz mono, from raw phone sound. */
export function encodeClip(chunks: readonly Uint8Array[]): Uint8Array {
  const pcm = Buffer.concat(chunks);
  const samples = Math.floor(pcm.length / (INPUT_FRAME_BYTES * FRAMES_PER_SAMPLE));
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write("RIFF", 0, "ascii");
  wav.writeUInt32LE(36 + samples * 2, 4);
  wav.write("WAVEfmt ", 8, "ascii");
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(CLIP_RATE, 24);
  wav.writeUInt32LE(CLIP_RATE * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36, "ascii");
  wav.writeUInt32LE(samples * 2, 40);
  const values = FRAMES_PER_SAMPLE * 2;
  for (let index = 0; index < samples; index += 1) {
    let sum = 0;
    for (let value = 0; value < values; value += 1) sum += pcm.readInt16LE((index * values + value) * 2);
    wav.writeInt16LE(Math.round(sum / values), 44 + index * 2);
  }
  return wav;
}

/** The loudest sample as a fraction from 0 to 1, so an agent can tell silence apart. */
export function clipPeak(wav: Uint8Array): number {
  const buffer = Buffer.from(wav.buffer, wav.byteOffset, wav.byteLength);
  let peak = 0;
  for (let at = 44; at + 1 < buffer.length; at += 2) peak = Math.max(peak, Math.abs(buffer.readInt16LE(at)));
  return Math.min(1, peak / 32_767);
}

/** Below this the phone played nothing: a digital copy has no noise of its own. */
const NOTHING = 0.0005;
const GOOD_PEAK = 0.5;
const MAX_GAIN = 64;

/** True when raw phone sound holds nothing at all. */
export function isSilent(chunks: readonly Uint8Array[]): boolean {
  const pcm = Buffer.concat(chunks);
  for (let at = 0; at + 1 < pcm.length; at += 2) if (Math.abs(pcm.readInt16LE(at)) > NOTHING * 32_767) return false;
  return true;
}

/**
 * Makes a quiet clip of the phone's sound louder. Android has a volume of its own for sound sent to a PC,
 * often a low one that the user never sees, and changing it on the phone could make their headphones loud.
 */
export function louder(wav: Uint8Array): Uint8Array {
  const peak = clipPeak(wav);
  if (peak < NOTHING || peak >= GOOD_PEAK) return wav;
  const gain = Math.min(MAX_GAIN, GOOD_PEAK / peak);
  const clip = Buffer.from(wav);
  for (let at = 44; at + 1 < clip.length; at += 2) clip.writeInt16LE(Math.round(clip.readInt16LE(at) * gain), at);
  return clip;
}
