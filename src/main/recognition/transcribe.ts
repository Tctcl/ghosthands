import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { Transcript } from "../../shared/recognition.js";

/** Below this, on average per word piece, the words are made up from noise. */
const MADE_UP = 0.5;
/** Real speech in the tests was at 0.82 or more, words invented from noise at 0.77 or less. */
const UNSURE = 0.8;
const TIMEOUT_MS = 90_000;
/** The model looks at 30 seconds in 1500 steps. */
const STEPS_PER_SECOND = 50;

export type ProgramRunner = (file: string, args: readonly string[], timeoutMs: number) => Promise<void>;

const outputSchema = z.object({
  result: z.object({ language: z.string() }),
  transcription: z.array(z.object({ text: z.string(), tokens: z.array(z.object({ text: z.string(), p: z.number() })) })),
});

export function whisperArguments(model: string, sound: string, output: string, seconds: number, language: string | undefined): string[] {
  // Looking at less than the usual 30 seconds halves the time for short recordings.
  const steps = Math.min(1500, Math.max(512, Math.ceil((seconds * STEPS_PER_SECOND + 128) / 64) * 64));
  return [
    "-m", model, "-f", sound, "-l", language ?? "auto",
    "-t", "6", "-bs", "1", "-ac", String(steps),
    "-ng", "-sns", "-np", "-nt", "-ojf", "-of", output,
  ];
}

/** The words in whisper-cli's JSON output, without its notes about noises. */
export function readTranscript(json: string): Transcript {
  const { result, transcription } = outputSchema.parse(JSON.parse(json));
  const tokens = transcription.flatMap((part) => part.tokens).filter((token) => !token.text.startsWith("[_"));
  const certainty = tokens.reduce((sum, token) => sum + token.p, 0) / Math.max(1, tokens.length);
  const text = transcription
    .map((part) => part.text)
    .join("")
    .replaceAll(/\[[^\]]*\]|\([^)]*\)|[♪♫]/g, " ")
    .replaceAll(/\s+/g, " ")
    .trim();
  if (certainty < MADE_UP || !/[\p{L}\p{N}]/u.test(text)) return { text: "", unsure: false };
  return { text, language: result.language, unsure: certainty < UNSURE };
}

/** Writes down what is said in a 16 kHz WAV file. The files it needs are deleted right after. */
export async function transcribe(options: {
  readonly program: string;
  readonly model: string;
  /** An empty folder of its own. */
  readonly folder: string;
  readonly wav: Uint8Array;
  readonly seconds: number;
  readonly language?: string | undefined;
  readonly run: ProgramRunner;
}): Promise<Transcript> {
  const sound = join(options.folder, "sound.wav");
  const output = join(options.folder, "words");
  try {
    writeFileSync(sound, options.wav);
    await options.run(options.program, whisperArguments(options.model, sound, output, options.seconds, options.language), TIMEOUT_MS);
    // Whisper can cut a letter in half at the end of a piece, so this must not be strict about UTF-8.
    return readTranscript(readFileSync(`${output}.json`, "utf8"));
  } finally {
    rmSync(options.folder, { recursive: true, force: true });
  }
}
