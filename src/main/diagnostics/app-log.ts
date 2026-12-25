import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
} from "node:fs";
import { join } from "node:path";
import { extractSerials, redact } from "../../shared/redact.js";

export type AppLogLevel = "error" | "warn" | "info";

export type AppLogArea =
  | "app"
  | "adb"
  | "screen"
  | "camera"
  | "audio"
  | "wifi"
  | "mcp"
  | "updates"
  | "window"
  | "agents"
  | "macros"
  | "recognition"
  | "rescue"
  | "switch"
  | "files"
  | "settings"
  | "games"
  | "diagnostics";

/** Rotate app.log once it reaches 1 MB, keeping two old files. */
export const APP_LOG_MAX_BYTES = 1024 * 1024;
export const APP_LOG_KEEP_OLD = 2;
export const APP_LOG_TAIL_LINES = 500;
const MAX_LINE_CHARS = 32 * 1024;

export interface AppLogRedactContext {
  readonly homeDir?: string | undefined;
  readonly userName?: string | undefined;
  readonly hostName?: string | undefined;
}

export interface AppLogFs {
  mkdir(path: string): void;
  exists(path: string): boolean;
  size(path: string): number;
  append(path: string, text: string): void;
  rename(from: string, to: string): void;
  remove(path: string): void;
  read(path: string): string;
}

const nodeAppLogFs: AppLogFs = {
  mkdir: (path) => {
    mkdirSync(path, { recursive: true });
  },
  exists: (path) => existsSync(path),
  size: (path) => {
    try {
      const stats = statSync(path);
      return stats.isFile() ? stats.size : 0;
    } catch {
      return 0;
    }
  },
  append: (path, text) => {
    appendFileSync(path, text, "utf8");
  },
  rename: (from, to) => {
    renameSync(from, to);
  },
  remove: (path) => {
    rmSync(path, { force: true });
  },
  read: (path) => readFileSync(path, "utf8"),
};

function defaultSchedule(callback: () => void): void {
  const handle = setImmediate(callback);
  handle.unref();
}

export interface AppLogOptions {
  /** Directory that holds app.log (normally the app data folder's logs folder). */
  readonly dir: string;
  /** File name inside dir. Defaults to app.log. */
  readonly fileName?: string;
  readonly maxBytes?: number;
  readonly keepOld?: number;
  readonly now?: () => Date;
  readonly redactContext?: AppLogRedactContext;
  readonly knownSerials?: readonly string[];
  readonly fs?: AppLogFs;
  /** Prints entries to the console in development. */
  readonly echo?: (level: AppLogLevel, line: string) => void;
  readonly schedule?: (callback: () => void) => void;
}

export interface AppLogTailEntry {
  readonly level: AppLogLevel;
  readonly line: string;
}

function utf8Length(text: string): number {
  return new TextEncoder().encode(text).length;
}

/** Turns unknown console arguments into one plain string, keeping error stacks. */
export function formatLogMessage(parts: readonly unknown[]): string {
  return parts
    .map((part) => {
      if (part instanceof Error) {
        return part.stack !== undefined && part.stack !== "" ? part.stack : `${part.name}: ${part.message}`;
      }
      if (typeof part === "string") return part;
      if (part === undefined) return "undefined";
      try {
        return String(part);
      } catch {
        return "[unprintable]";
      }
    })
    .join(" ");
}

/**
 * Writes redacted one-line log entries to logs/app.log. Info and warn entries
 * are buffered and flushed on the next tick. Errors flush synchronously so a
 * crash keeps them. Every file operation is guarded: logging never throws.
 */
export class AppLog {
  readonly file: string;
  private readonly dir: string;
  private readonly maxBytes: number;
  private readonly keepOld: number;
  private readonly now: () => Date;
  private readonly context: AppLogRedactContext;
  private readonly fs: AppLogFs;
  private readonly echo: ((level: AppLogLevel, line: string) => void) | undefined;
  private readonly schedule: (callback: () => void) => void;
  private readonly knownSerials = new Set<string>();
  private readonly serialLabels = new Map<string, string>();
  private nextSerial = 1;
  private readonly pending: string[] = [];
  private readonly tail: AppLogTailEntry[] = [];
  private scheduled = false;
  private closed = false;

  constructor(options: AppLogOptions) {
    this.dir = options.dir;
    this.file = join(options.dir, options.fileName ?? "app.log");
    this.maxBytes = Math.max(1, options.maxBytes ?? APP_LOG_MAX_BYTES);
    this.keepOld = Math.max(0, options.keepOld ?? APP_LOG_KEEP_OLD);
    this.now = options.now ?? (() => new Date());
    this.context = options.redactContext ?? {};
    for (const serial of options.knownSerials ?? []) this.knownSerials.add(serial);
    this.fs = options.fs ?? nodeAppLogFs;
    this.echo = options.echo;
    this.schedule = options.schedule ?? defaultSchedule;
  }

  /** Remembers a serial so later lines always use the same phone-N label. */
  rememberSerial(serial: string): void {
    if (serial !== "") this.knownSerials.add(serial);
  }

  info(area: AppLogArea, message: string): void {
    this.write("info", area, message);
  }

  warn(area: AppLogArea, message: string): void {
    this.write("warn", area, message);
  }

  error(area: AppLogArea, message: string): void {
    this.write("error", area, message);
  }

  /** The newest log lines kept in memory, oldest first. */
  tailLines(limit: number): string[] {
    if (limit <= 0) return [];
    return this.tail.slice(-limit).map((entry) => entry.line);
  }

  /** The newest error and warn lines kept in memory, oldest first. */
  recentErrors(limit: number): string[] {
    if (limit <= 0) return [];
    return this.tail
      .filter((entry) => entry.level !== "info")
      .slice(-limit)
      .map((entry) => entry.line);
  }

  /** Writes buffered entries now. Safe to call at any time. */
  flush(): void {
    try {
      this.flushPending();
    } catch {
      // Logging never throws.
    }
  }

  /** Flushes and stops scheduling new buffer flushes. */
  close(): void {
    this.flush();
    this.closed = true;
  }

  /** Reads the current log file, or an empty string when it is missing. */
  readFile(): string {
    try {
      return this.fs.exists(this.file) ? this.fs.read(this.file) : "";
    } catch {
      return "";
    }
  }

  /** Applies the same redaction and serial labels to another piece of text, such as a report. */
  redactText(text: string): string {
    try {
      this.labelSerials(text);
      return redact(text, {
        ...this.context,
        serialLabels: this.serialLabels,
        knownSerials: [...this.knownSerials],
      });
    } catch {
      // Never hand out text that could not be cleaned.
      return "The report could not be cleaned, so its text was left out.";
    }
  }

  private labelSerials(text: string): void {
    for (const serial of extractSerials(text, [...this.knownSerials])) {
      if (this.serialLabels.has(serial)) continue;
      this.serialLabels.set(serial, `phone-${this.nextSerial}`);
      this.nextSerial += 1;
    }
  }

  private write(level: AppLogLevel, area: AppLogArea, message: string): void {
    try {
      const time = this.now().toISOString();
      // One entry is one line, so a multi-line command can't slip past the redaction.
      const flat = message.replace(/\s*\r?\n\s*/g, " | ");
      const rawLine = `${time} ${level.toUpperCase()} ${area} ${flat}`;
      this.labelSerials(flat);
      const redacted = redact(rawLine, {
        ...this.context,
        serialLabels: this.serialLabels,
        knownSerials: [...this.knownSerials],
      });
      const line = redacted.length > MAX_LINE_CHARS ? `${redacted.slice(0, MAX_LINE_CHARS)} [truncated]` : redacted;

      this.rememberTail(level, line);
      this.echo?.(level, line);

      if (level === "error") {
        this.flushPending();
        this.appendSync(line);
      } else {
        this.pending.push(line);
        this.scheduleFlush();
      }
    } catch {
      // Logging never throws.
    }
  }

  private rememberTail(level: AppLogLevel, line: string): void {
    this.tail.push({ level, line });
    while (this.tail.length > APP_LOG_TAIL_LINES) this.tail.shift();
  }

  private scheduleFlush(): void {
    if (this.scheduled || this.closed) return;
    this.scheduled = true;
    try {
      this.schedule(() => {
        this.scheduled = false;
        this.flush();
      });
    } catch {
      this.scheduled = false;
      this.flush();
    }
  }

  private flushPending(): void {
    while (this.pending.length > 0) {
      const line = this.pending.shift();
      if (line !== undefined) this.appendSync(line);
    }
  }

  private appendSync(line: string): void {
    try {
      this.fs.mkdir(this.dir);
      const bytes = utf8Length(`${line}\n`);
      const currentSize = this.safeSize();
      if (currentSize > 0 && currentSize + bytes > this.maxBytes) this.rotate();
      this.fs.append(this.file, `${line}\n`);
    } catch {
      // Logging never throws.
    }
  }

  private safeSize(): number {
    try {
      return this.fs.size(this.file);
    } catch {
      return 0;
    }
  }

  private rotate(): void {
    try {
      if (this.keepOld === 0) {
        this.fs.remove(this.file);
        return;
      }
      this.fs.remove(`${this.file}.${this.keepOld}`);
      for (let index = this.keepOld - 1; index >= 1; index--) {
        const from = `${this.file}.${index}`;
        const to = `${this.file}.${index + 1}`;
        if (this.fs.exists(from)) this.fs.rename(from, to);
      }
      if (this.fs.exists(this.file)) this.fs.rename(this.file, `${this.file}.1`);
    } catch {
      // Keep appending to the current file if rotation fails.
    }
  }
}

let activeLog: AppLog | undefined;

export function configureAppLog(log: AppLog | undefined): void {
  activeLog = log;
}

export function getAppLog(): AppLog | undefined {
  return activeLog;
}

export function logAt(area: AppLogArea, level: AppLogLevel, ...parts: readonly unknown[]): void {
  try {
    const message = formatLogMessage(parts);
    if (level === "error") activeLog?.error(area, message);
    else if (level === "warn") activeLog?.warn(area, message);
    else activeLog?.info(area, message);
  } catch {
    // Logging never throws.
  }
}

export function logError(area: AppLogArea, ...parts: readonly unknown[]): void {
  logAt(area, "error", ...parts);
}

export function logWarn(area: AppLogArea, ...parts: readonly unknown[]): void {
  logAt(area, "warn", ...parts);
}

export function logInfo(area: AppLogArea, ...parts: readonly unknown[]): void {
  logAt(area, "info", ...parts);
}

/** Chooses warn for lines that mention a failure, info for normal milestones. */
export function logAdaptive(area: AppLogArea, ...parts: readonly unknown[]): void {
  const message = formatLogMessage(parts);
  if (/\b(?:failed|failure|error|could not|unable|stopped|exception)\b/i.test(message)) logAt(area, "warn", message);
  else logAt(area, "info", message);
}

/** Console echo for development: errors on stderr, info on stdout. */
export function devConsoleEcho(level: AppLogLevel, line: string): void {
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.info(line);
}
