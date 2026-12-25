import { execFile } from "node:child_process";
import { join } from "node:path";
import { RecognitionFiles, SPEECH_MODEL, TEXT_FILES, WHISPER_WINDOWS } from "./files.js";
import { Recognition } from "./service.js";
import { TextReader, type TextProcess } from "./text-reader.js";
import type { ProgramRunner } from "./transcribe.js";

/** Windows ends a program with this when a DLL it needs is missing. */
const MISSING_DLL = 0xc0000135;

const runProgram: ProgramRunner = (file, args, timeoutMs) =>
  new Promise((resolve, reject) => {
    execFile(file, args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (error) => {
      if (error === null) resolve();
      else if (error.code === MISSING_DLL) {
        reject(new Error("Speech recognition needs the Microsoft Visual C++ Redistributable (x64), which Microsoft offers for free. Install it and try again."));
      } else if (error.killed === true) reject(new Error("Writing down the words took too long. Try fewer seconds."));
      else reject(new Error(`Speech recognition stopped with an error (${String(error.code)}). Try again.`));
    });
  });

export function createRecognition(options: {
  readonly dir: string;
  readonly tempDir: string;
  readonly platform: NodeJS.Platform;
  readonly arch: string;
  /** An installed whisper.cpp, used where Ghosthands has no download for it. */
  readonly whisperOnPath: string | undefined;
  readonly startReader: (folder: string) => TextProcess;
  readonly log: (line: string) => void;
}): Recognition {
  const { platform, arch, whisperOnPath } = options;
  const supported = arch === "x64" && (platform === "win32" || platform === "linux");
  const download = platform === "win32" && arch === "x64";
  const speech = download
    ? { files: [WHISPER_WINDOWS, SPEECH_MODEL] }
    : {
        files: [SPEECH_MODEL],
        ...(whisperOnPath === undefined
          ? { problem: "Speech recognition needs whisper.cpp here. Install it so that whisper-cli is on your PATH, then restart Ghosthands." }
          : {}),
      };
  return new Recognition({
    files: new RecognitionFiles({
      dir: options.dir,
      parts: {
        text: { files: TEXT_FILES, ...(supported ? {} : { problem: "Reading text needs a 64-bit Intel or AMD processor." }) },
        speech,
      },
      log: options.log,
    }),
    reader: new TextReader(options.startReader),
    run: runProgram,
    tempDir: options.tempDir,
    whisper: (folder) => (download ? join(folder, "whisper-cli.exe") : (whisperOnPath ?? "whisper-cli")),
  });
}
