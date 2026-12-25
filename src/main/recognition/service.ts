import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import type { RecognitionPart, RecognitionState, Transcript } from "../../shared/recognition.js";
import type { RecognitionFiles } from "./files.js";
import type { Picture } from "./lines.js";
import type { FoundLine, TextReader } from "./text-reader.js";
import { transcribe, type ProgramRunner } from "./transcribe.js";

/** A call waits this long for a first download. Agents give up on calls after about a minute. */
const PATIENCE_MS = 40_000;

export interface RecognitionDeps {
  readonly files: RecognitionFiles;
  readonly reader: TextReader;
  readonly run: ProgramRunner;
  readonly tempDir: string;
  /** Windows gets whisper.cpp as a download. Elsewhere the user installs it. */
  readonly whisper: (folder: string) => string;
}

/** Reads text from the screen and writes down speech, on this PC only. */
export class Recognition {
  constructor(private readonly deps: RecognitionDeps) {}

  states(): readonly RecognitionState[] {
    return this.deps.files.states();
  }

  async get(part: RecognitionPart): Promise<void> {
    await this.deps.files.ensure(part, 20 * 60_000);
  }

  async remove(part: RecognitionPart): Promise<void> {
    if (part === "text") this.deps.reader.stop();
    await this.deps.files.remove(part);
  }

  /** Every line of text in a picture. */
  async lines(picture: Picture): Promise<readonly FoundLine[]> {
    return this.deps.reader.read(await this.deps.files.ensure("text", PATIENCE_MS), picture, true);
  }

  /** The text of a picture that holds a single line. */
  async line(picture: Picture): Promise<FoundLine | undefined> {
    // Someone is watching live, so a download is reported at once instead of waited for.
    return (await this.deps.reader.read(await this.deps.files.ensure("text", 0), picture, false))[0];
  }

  /** Downloads what transcribe needs, before anything is recorded. */
  async prepareSpeech(): Promise<void> {
    await this.deps.files.ensure("speech", PATIENCE_MS);
  }

  async transcribe(wav: Uint8Array, seconds: number, language?: string): Promise<Transcript> {
    const folder = await this.deps.files.ensure("speech", PATIENCE_MS);
    return transcribe({
      program: this.deps.whisper(folder),
      model: join(folder, "speech.bin"),
      folder: mkdtempSync(join(this.deps.tempDir, "ghosthands-speech-")),
      wav,
      seconds,
      language,
      run: this.deps.run,
    });
  }

  stop(): void {
    this.deps.files.stop();
    this.deps.reader.stop();
  }
}
