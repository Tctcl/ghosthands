import { createHash } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync, writeSync } from "node:fs";
import { basename, join } from "node:path";
import type { RecognitionPart, RecognitionState } from "../../shared/recognition.js";
import { readZip } from "../platform-tools/unzip.js";

export interface PinnedFile {
  readonly name: string;
  readonly url: string;
  readonly bytes: number;
  readonly sha256: string;
  /** A zip to unpack: only the files whose name matches are kept, without their folders. */
  readonly unpack?: RegExp;
}

const HUGGING_FACE = "https://huggingface.co";

/** Fixed versions with their checksums, so a changed file on the server is never used. */
export const TEXT_FILES: readonly PinnedFile[] = [
  {
    name: "find.onnx",
    url: `${HUGGING_FACE}/PaddlePaddle/PP-OCRv5_mobile_det_onnx/resolve/e6f4fa85f00e168c862bc462aebca69eef9b3d3d/inference.onnx`,
    bytes: 4_826_518,
    sha256: "a431985659dc921974177a95adcfbb90fd9e51989a5e04d70d0b75f597b6e61d",
  },
  {
    name: "read.onnx",
    url: `${HUGGING_FACE}/PaddlePaddle/latin_PP-OCRv5_mobile_rec_onnx/resolve/89d3a50e2c27e2e7cceeab0e944c25c807d5db4f/inference.onnx`,
    bytes: 8_042_023,
    sha256: "7888113072263cb471b93f66dd5e2ad70548dc526fa1ace760d0d973dd121498",
  },
];

export const SPEECH_MODEL: PinnedFile = {
  name: "speech.bin",
  url: `${HUGGING_FACE}/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-base-q5_1.bin`,
  bytes: 59_707_625,
  sha256: "422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898",
};

export const WHISPER_WINDOWS: PinnedFile = {
  name: "whisper-b5907.zip",
  url: "https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip",
  bytes: 9_168_428,
  sha256: "ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b",
  unpack: /^(whisper-cli\.exe|whisper\.dll|ggml[\w-]*\.dll)$/,
};

/** A download may take this long in total. */
const DOWNLOAD_MS = 20 * 60_000;

export type RecognitionFetch = (url: string, init: { readonly signal: AbortSignal; readonly redirect: "follow" }) => Promise<Response>;

export interface RecognitionFilesOptions {
  readonly dir: string;
  readonly parts: Readonly<Record<RecognitionPart, { readonly files: readonly PinnedFile[]; readonly problem?: string }>>;
  readonly fetch?: RecognitionFetch;
  readonly log?: (line: string) => void;
}

interface Getting {
  readonly done: Promise<void>;
  readonly abort: AbortController;
  received: number;
}

const NAMES: Readonly<Record<RecognitionPart, string>> = { text: "text reader", speech: "speech recognition" };

/** Keeps the downloaded models and programs, each checked against its checksum. */
export class RecognitionFiles {
  private readonly getting = new Map<RecognitionPart, Getting>();
  private readonly problems = new Map<RecognitionPart, string>();

  constructor(private readonly options: RecognitionFilesOptions) {}

  folder(part: RecognitionPart): string {
    return join(this.options.dir, part);
  }

  states(): readonly RecognitionState[] {
    return (["text", "speech"] as const).map((part) => {
      const { files, problem } = this.options.parts[part];
      const bytes = files.reduce((sum, file) => sum + file.bytes, 0);
      const running = this.getting.get(part);
      const trouble = problem ?? this.problems.get(part);
      return {
        part,
        offered: problem === undefined,
        status: running !== undefined ? "getting" : problem === undefined && this.ready(part) ? "ready" : "missing",
        bytes,
        progress: running === undefined ? 0 : Math.min(1, running.received / bytes),
        ...(trouble === undefined ? {} : { problem: trouble }),
      };
    });
  }

  ready(part: RecognitionPart): boolean {
    return this.options.parts[part].files.every((file) => this.has(part, file));
  }

  /**
   * The folder with everything in it. Starts the download when something is missing, and waits up
   * to patienceMs for it. The download goes on after that, so a later call finds it done.
   */
  async ensure(part: RecognitionPart, patienceMs: number): Promise<string> {
    const { problem } = this.options.parts[part];
    if (problem !== undefined) throw new Error(problem);
    if (!this.getting.has(part) && this.ready(part)) return this.folder(part);
    const running = this.start(part);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<"late">((resolve) => {
      timer = setTimeout(() => resolve("late"), patienceMs);
    });
    try {
      if ((await Promise.race([running.done, late])) === "late") {
        const percent = Math.round((this.states().find((state) => state.part === part)?.progress ?? 0) * 100);
        throw new Error(`Ghosthands is downloading its ${NAMES[part]}, which happens once (${percent}% done). Try again in a minute.`);
      }
    } finally {
      clearTimeout(timer);
    }
    return this.folder(part);
  }

  async remove(part: RecognitionPart): Promise<void> {
    const running = this.getting.get(part);
    running?.abort.abort();
    await running?.done.catch(() => undefined);
    this.problems.delete(part);
    rmSync(this.folder(part), { recursive: true, force: true });
  }

  /** Ends running downloads when the app closes. */
  stop(): void {
    for (const { abort } of this.getting.values()) abort.abort();
  }

  private has(part: RecognitionPart, file: PinnedFile): boolean {
    // An unpacked archive leaves an empty marker with its name, written last.
    const path = join(this.folder(part), file.name);
    return existsSync(path) && (file.unpack !== undefined || statSync(path).size === file.bytes);
  }

  private start(part: RecognitionPart): Getting {
    const existing = this.getting.get(part);
    if (existing !== undefined) return existing;
    this.problems.delete(part);
    const abort = new AbortController();
    const running: Getting = { abort, received: 0, done: Promise.resolve() };
    const done = this.get(part, running)
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        if (!abort.signal.aborted) this.problems.set(part, message);
        this.options.log?.(`could not get the ${NAMES[part]}: ${message}`);
        throw error;
      })
      .finally(() => this.getting.delete(part));
    // Nobody may be waiting any more when it fails.
    done.catch(() => undefined);
    const entry = Object.assign(running, { done });
    this.getting.set(part, entry);
    this.options.log?.(`getting the ${NAMES[part]}`);
    return entry;
  }

  private async get(part: RecognitionPart, running: Getting): Promise<void> {
    const folder = this.folder(part);
    mkdirSync(folder, { recursive: true });
    for (const file of this.options.parts[part].files) {
      if (this.has(part, file)) {
        running.received += file.bytes;
        continue;
      }
      const partial = join(folder, `${file.name}.part`);
      try {
        await this.download(file, partial, running);
        if (file.unpack === undefined) renameSync(partial, join(folder, file.name));
        else {
          for (const entry of readZip(readFileSync(partial))) {
            const name = basename(entry.name.replaceAll("\\", "/"));
            if (!entry.directory && file.unpack.test(name)) writeFileSync(join(folder, name), entry.data);
          }
          writeFileSync(join(folder, file.name), "");
        }
      } finally {
        rmSync(partial, { force: true });
      }
    }
  }

  private async download(file: PinnedFile, path: string, running: Getting): Promise<void> {
    const signal = AbortSignal.any([running.abort.signal, AbortSignal.timeout(DOWNLOAD_MS)]);
    const host = new URL(file.url).host;
    const hash = createHash("sha256");
    let size = 0;
    const out = openSync(path, "w");
    try {
      const response = await (this.options.fetch ?? globalThis.fetch)(file.url, { signal, redirect: "follow" });
      if (!response.ok || response.body === null) throw new Error(`${host} answered with status ${response.status}. Try again later.`);
      const reader = response.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > file.bytes) {
          await reader.cancel().catch(() => undefined);
          break;
        }
        hash.update(value);
        writeSync(out, value);
        running.received += value.byteLength;
      }
    } catch (error) {
      if (error instanceof Error && error.message.startsWith(host)) throw error;
      throw new Error(`Could not download from ${host}. Check your internet connection and try again.`, { cause: error });
    } finally {
      closeSync(out);
    }
    if (size !== file.bytes || hash.digest("hex") !== file.sha256) {
      throw new Error(`The download from ${host} was not the expected file, so it was thrown away. Try again later.`);
    }
  }
}
