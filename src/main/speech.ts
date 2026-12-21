import { spawn } from "node:child_process";
import { posix, win32 } from "node:path";
import type { SpeechBackend, SpeechInfo } from "../shared/rescue.js";

export interface SpeechLookup {
  readonly platform: NodeJS.Platform;
  readonly pathEnv: string | undefined;
  readonly exists?: (path: string) => boolean;
}

export interface SpeechDetection {
  readonly info: SpeechInfo;
  /** Absolute or PATH-resolved command to run, when available. */
  readonly command?: string;
}

function pathImpl(platform: NodeJS.Platform): typeof posix | typeof win32 {
  return platform === "win32" ? win32 : posix;
}

/** Finds an executable on PATH by checking each folder with the injected exists function. */
export function findOnPath(
  name: string,
  platform: NodeJS.Platform,
  pathEnv: string | undefined,
  exists: (path: string) => boolean,
): string | undefined {
  if (pathEnv === undefined || pathEnv.trim() === "") return undefined;
  const impl = pathImpl(platform);
  const delimiter = platform === "win32" ? ";" : ":";
  const candidates = platform === "win32" && !/\.exe$/i.test(name) ? [name, `${name}.exe`] : [name];
  for (const dir of pathEnv.split(delimiter)) {
    const trimmed = dir.trim().replace(/^"|"$/g, "");
    if (trimmed === "") continue;
    for (const candidate of candidates) {
      const full = impl.join(trimmed, candidate);
      if (exists(full)) return full;
    }
  }
  return undefined;
}

/**
 * Detects optional PC text-to-speech: SAPI through PowerShell on Windows, espeak-ng or spd-say on Linux.
 * Nothing is installed or required for the rescue guide.
 */
export function detectSpeech(lookup: SpeechLookup): SpeechDetection {
  const exists = lookup.exists ?? (() => true);
  if (lookup.platform === "win32") {
    const command = findOnPath("powershell", "win32", lookup.pathEnv, exists) ?? (lookup.pathEnv === undefined ? "powershell.exe" : undefined);
    if (command !== undefined) {
      return { info: { available: true, backend: "sapi" }, command };
    }
    return {
      info: {
        available: false,
        backend: "none",
        reason: "PowerShell was not found on PATH. Voice steps can still be exported as instructions.",
      },
    };
  }
  if (lookup.platform === "linux") {
    const espeak = findOnPath("espeak-ng", "linux", lookup.pathEnv, exists);
    if (espeak !== undefined) return { info: { available: true, backend: "espeak-ng" }, command: espeak };
    const spd = findOnPath("spd-say", "linux", lookup.pathEnv, exists);
    if (spd !== undefined) return { info: { available: true, backend: "spd-say" }, command: spd };
    return {
      info: {
        available: false,
        backend: "none",
        reason: "Install espeak-ng or spd-say to speak voice steps on this PC.",
      },
    };
  }
  return {
    info: {
      available: false,
      backend: "none",
      reason: "PC speech is available on Windows and Linux only. Voice steps can still be exported as instructions.",
    },
  };
}

export interface SpeechCommand {
  readonly command: string;
  readonly args: readonly string[];
  /** Text written to stdin, for the PowerShell SAPI script. */
  readonly input?: string;
}

const SAPI_SCRIPT = "$s=New-Object -ComObject SAPI.SpVoice; $s.Speak([Console]::In.ReadToEnd())";

/** Builds the spawn arguments for a speech backend. Never builds a shell string. */
export function speechCommandFor(backend: SpeechBackend, command: string, text: string): SpeechCommand {
  switch (backend) {
    case "sapi":
      return {
        command,
        args: ["-NoProfile", "-NonInteractive", "-Command", SAPI_SCRIPT],
        input: text,
      };
    case "espeak-ng":
      // espeak-ng uses getopt: -- ends options, so text starting with "-" is spoken, not parsed.
      return { command, args: ["--", text] };
    case "spd-say":
      // spd-say uses getopt_long: -w waits for speech, -- ends options before the text.
      return { command, args: ["-w", "--", text] };
    case "none":
      return { command, args: [] };
  }
}

/** Speaks text on the PC. Resolves when the speech command exits; rejects with a clear reason otherwise. */
export function speakText(detection: SpeechDetection, text: string): Promise<void> {
  const { info, command } = detection;
  if (!info.available || command === undefined || info.backend === "none") {
    return Promise.reject(new Error(info.reason ?? "PC speech is not available."));
  }
  const spec = speechCommandFor(info.backend, command, text);
  return new Promise<void>((resolve, reject) => {
    let settled = false;
    let stderr = "";
    const child = spawn(spec.command, [...spec.args], {
      windowsHide: true,
      stdio: [spec.input === undefined ? "ignore" : "pipe", "ignore", "pipe"],
    });
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill();
      reject(new Error("PC speech took too long and was stopped."));
    }, 30_000);
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    child.once("error", (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error(`PC speech could not start: ${error.message}`));
    });
    child.once("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code === 0) {
        resolve();
        return;
      }
      const detail = stderr.trim();
      reject(new Error(`PC speech failed${detail === "" ? "" : `: ${detail}`}`));
    });
    if (spec.input !== undefined) child.stdin?.end(spec.input);
  });
}
